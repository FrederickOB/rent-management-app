import {
  CfnOutput,
  Duration,
  RemovalPolicy,
  Stack,
  type StackProps,
  Validations,
} from 'aws-cdk-lib';
import * as cloudtrail from 'aws-cdk-lib/aws-cloudtrail';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import type { Construct } from 'constructs';
import type { EnvironmentConfig, RotationVariable } from '../../config';
import {
  DB_ROLES,
  PASSWORD_EXCLUDED_CHARACTERS,
  rotationSecretName,
  secretName,
  secretsToCreate,
} from '../app-contract';
import {
  accessLogBucket,
  acknowledge,
  addStatementWithReason,
  BUCKET_BASE,
  PARTITION,
  rotatingKey,
  sameStackArnFinding,
} from '../common';
import { bucketName, databaseInstanceId, keyAlias } from '../names';
import { evidenceBypassDeny, evidenceIfNoneMatchRequired } from './storage-policies';

export interface DataStackProps extends StackProps {
  readonly config: EnvironmentConfig;
  /** The Backup stack's key, in the second region (a cross-region reference). */
  readonly replicaKeyArn: string;
}

/**
 * Everything stateful in the primary region: the network, the keys, the database and its
 * secrets, the application secrets and the two buckets. Kept apart from the services so that a
 * service change never touches it, and every resource that holds data is retained on delete.
 */
export class DataStack extends Stack {
  readonly vpc: ec2.Vpc;
  readonly keys: {
    readonly fieldEncryption: kms.IKey;
    readonly database: kms.Key;
    readonly storage: kms.Key;
    readonly logs: kms.Key;
  };
  readonly database: rds.DatabaseInstance;
  readonly databaseSecurityGroup: ec2.SecurityGroup;
  readonly migrationSecurityGroup: ec2.SecurityGroup;
  readonly databaseSecrets: {
    readonly master: secretsmanager.ISecret;
    readonly owner: secretsmanager.ISecret;
    readonly appLogin: secretsmanager.ISecret;
  };
  readonly appSecrets: ReadonlyMap<string, secretsmanager.ISecret>;
  readonly rotationSecrets: ReadonlyMap<RotationVariable, secretsmanager.ISecret>;
  readonly filesBucket: s3.Bucket;
  readonly evidenceBucket: s3.Bucket;
  readonly accessLogsBucket: s3.Bucket;
  /** KMS_KEY_ID of the api and worker. */
  readonly fieldKeyArn: string;
  private readonly zones: string[];

  constructor(scope: Construct, id: string, props: DataStackProps) {
    super(scope, id, props);
    const { config } = props;
    this.zones = [`${config.region}a`, `${config.region}b`];

    // ---- Keys (decision 7) ----
    // Multi-Region, so a restore in the second region can still decrypt what the database holds
    // (the Recovery stack keeps the replica). This can only be chosen when the key is created.
    // An environment rebuilt in the second region after losing its own (a regional restore)
    // uses that replica instead of a new key: config `fieldEncryptionKeyArn`.
    let fieldEncryption: kms.IKey;
    if (config.fieldEncryptionKeyArn) {
      fieldEncryption = kms.Key.fromKeyArn(
        this,
        'FieldEncryptionKey',
        config.fieldEncryptionKeyArn,
      );
    } else {
      const created = rotatingKey(this, 'FieldEncryptionKey', {
        alias: keyAlias(config, 'field-encryption'),
        description: `Rent ${config.name}: envelope keys for field encryption (ID and account numbers)`,
      });
      (created.node.defaultChild as kms.CfnKey).multiRegion = true;
      fieldEncryption = created;
    }
    this.fieldKeyArn = fieldEncryption.keyArn;
    this.keys = {
      fieldEncryption,
      database: rotatingKey(this, 'DatabaseKey', {
        alias: keyAlias(config, 'database'),
        description: `Rent ${config.name}: the database, its snapshots and Performance Insights`,
      }),
      storage: rotatingKey(this, 'StorageKey', {
        alias: keyAlias(config, 'storage'),
        description: `Rent ${config.name}: the files and evidence buckets`,
      }),
      logs: rotatingKey(this, 'LogsKey', {
        alias: keyAlias(config, 'logs'),
        description: `Rent ${config.name}: CloudWatch log groups`,
      }),
    };
    this.keys.logs.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: 'CloudWatchLogsInThisAccount',
        principals: [new iam.ServicePrincipal(`logs.${this.region}.amazonaws.com`)],
        actions: [
          'kms:Encrypt*',
          'kms:Decrypt*',
          'kms:ReEncrypt*',
          'kms:GenerateDataKey*',
          'kms:Describe*',
        ],
        resources: ['*'],
        conditions: {
          ArnLike: {
            'kms:EncryptionContext:aws:logs:arn': `arn:${this.partition}:logs:${this.region}:${this.account}:log-group:*`,
          },
        },
      }),
    );

    // ---- Network (M12 plan 4.2) ----
    const flowLogs = new logs.LogGroup(this, 'FlowLogs', {
      logGroupName: `/rent/${config.name}/vpc-flow-logs`,
      retention: config.logRetentionDays,
      encryptionKey: this.keys.logs,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    this.vpc = new ec2.Vpc(this, 'Vpc', {
      ipAddresses: ec2.IpAddresses.cidr(config.network.vpcCidr),
      // Named rather than looked up (see availabilityZones below).
      availabilityZones: this.zones,
      natGateways: 1,
      subnetConfiguration: [
        { name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
        { name: 'private', subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 20 },
        { name: 'database', subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
      ],
      gatewayEndpoints: { S3: { service: ec2.GatewayVpcEndpointAwsService.S3 } },
      flowLogs: {
        all: {
          destination: ec2.FlowLogDestination.toCloudWatchLogs(flowLogs),
          trafficType: ec2.FlowLogTrafficType.ALL,
        },
      },
    });

    Validations.of(this.vpc).acknowledge({
      id: 'CloudFormation-Validate::W3010',
      reason:
        'The zones are named on purpose: synth makes no AWS calls, so they cannot be looked up (ADR-015).',
    });

    // ---- Database (decision 6; M12 plan 4.4) ----
    this.databaseSecurityGroup = new ec2.SecurityGroup(this, 'DatabaseSg', {
      vpc: this.vpc,
      description: 'PostgreSQL: only the api, worker, migration task and secret rotation',
      allowAllOutbound: false,
    });
    this.migrationSecurityGroup = new ec2.SecurityGroup(this, 'MigrationSg', {
      vpc: this.vpc,
      description: 'The one-off migration and bootstrap tasks',
      allowAllOutbound: true,
    });
    const rotationSecurityGroup = new ec2.SecurityGroup(this, 'RotationSg', {
      vpc: this.vpc,
      description: 'Secrets Manager rotation functions for the database logins',
      allowAllOutbound: true,
    });
    for (const [client, label] of [
      [this.migrationSecurityGroup, 'migration and bootstrap tasks'],
      [rotationSecurityGroup, 'secret rotation'],
    ] as const) {
      this.databaseSecurityGroup.addIngressRule(client, ec2.Port.tcp(5432), label);
    }

    const engine = rds.DatabaseInstanceEngine.postgres({
      version: rds.PostgresEngineVersion.of(
        config.database.engineVersion,
        config.database.engineMajorVersion,
      ),
    });
    const parameterGroup = new rds.ParameterGroup(this, 'Parameters', {
      engine,
      name: `rent-${config.name}-postgres${config.database.engineMajorVersion}`,
      description: `Rent ${config.name}: close to the local PostgreSQL`,
      parameters: {
        timezone: 'UTC',
        log_timezone: 'UTC',
        log_min_duration_statement: '1000',
        // Slow statements are logged without their bound values, which can carry personal data
        // (CLAUDE.md section 10).
        log_parameter_max_length: '0',
        log_parameter_max_length_on_error: '0',
        // Role passwords travel as literals in ALTER ROLE (the RDS bootstrap, and Secrets
        // Manager's rotation functions), so no statement text is kept where they could land:
        // statements are never logged as such, a failing statement's text is not logged (its
        // error still is), and pg_stat_statements skips utility statements (review N2).
        log_statement: 'none',
        log_min_error_statement: 'panic',
        shared_preload_libraries: 'pg_stat_statements',
        'pg_stat_statements.track': 'top',
        'pg_stat_statements.track_utility': '0',
        'rds.force_ssl': '1',
      },
    });
    const instanceId = databaseInstanceId(config);
    // Named, so a restore (docs/runbooks/backup-restore.md) can put a new instance in the same
    // subnets, security group and parameters.
    const subnetGroup = new rds.SubnetGroup(this, 'DatabaseSubnets', {
      subnetGroupName: `rent-${config.name}-database`,
      description: `Rent ${config.name}: the isolated database subnets`,
      vpc: this.vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      removalPolicy: RemovalPolicy.RETAIN,
    });
    // Created here so they carry the logs key and the retention (RDS would create them bare).
    const databaseLogGroups = ['postgresql', 'upgrade'].map(
      (kind) =>
        new logs.LogGroup(this, `DatabaseLogs-${kind}`, {
          logGroupName: `/aws/rds/instance/${instanceId}/${kind}`,
          retention: config.logRetentionDays,
          encryptionKey: this.keys.logs,
          removalPolicy: RemovalPolicy.RETAIN,
        }),
    );
    this.database = new rds.DatabaseInstance(this, 'Database', {
      instanceIdentifier: instanceId,
      engine,
      instanceType: new ec2.InstanceType(config.database.instanceType),
      vpc: this.vpc,
      securityGroups: [this.databaseSecurityGroup],
      publiclyAccessible: false,
      multiAz: config.database.multiAz,
      storageType: rds.StorageType.GP3,
      allocatedStorage: config.database.allocatedStorageGiB,
      maxAllocatedStorage: config.database.maxAllocatedStorageGiB,
      storageEncrypted: true,
      storageEncryptionKey: this.keys.database,
      credentials: rds.Credentials.fromGeneratedSecret(DB_ROLES.master, {
        secretName: secretName(config, 'database/master'),
        excludeCharacters: PASSWORD_EXCLUDED_CHARACTERS,
        replicaRegions: [{ region: config.backupRegion }],
      }),
      subnetGroup,
      parameterGroup,
      port: 5432,
      backupRetention: Duration.days(config.database.backupRetentionDays),
      preferredBackupWindow: config.database.backupWindow,
      preferredMaintenanceWindow: config.database.maintenanceWindow,
      copyTagsToSnapshot: true,
      deletionProtection: config.database.deletionProtection,
      removalPolicy: RemovalPolicy.SNAPSHOT,
      autoMinorVersionUpgrade: true,
      caCertificate: rds.CaCertificate.RDS_CA_RSA2048_G1,
      enablePerformanceInsights: config.database.performanceInsights,
      ...(config.database.performanceInsights
        ? { performanceInsightEncryptionKey: this.keys.database }
        : {}),
      cloudwatchLogsExports: ['postgresql', 'upgrade'],
      iamAuthentication: false,
    });
    for (const group of databaseLogGroups) this.database.node.addDependency(group);
    if (config.database.replicateBackups) {
      // Decision 6: automated backups (and so point-in-time recovery) copied to the second region.
      const cfn = this.database.node.defaultChild as rds.CfnDBInstance;
      cfn.automaticBackupReplicationRegion = config.backupRegion;
      cfn.automaticBackupReplicationKmsKeyId = props.replicaKeyArn;
      cfn.automaticBackupReplicationRetentionPeriod = config.database.backupRetentionDays;
    }
    acknowledge(
      this.database,
      'AwsSolutions-RDS11',
      'The standard port: only the tasks, the migration task and rotation reach it (security group), so another number would hide nothing.',
    );
    acknowledge(
      this.database,
      'AwsSolutions-RDS6',
      'Password logins from Secrets Manager with automatic rotation (decision 6); IAM tokens would need application changes and expire every 15 minutes.',
    );
    if (!config.database.deletionProtection) {
      acknowledge(
        this.database,
        'AwsSolutions-RDS10',
        'Staging can be rebuilt from the demo seed; production has deletion protection (validated in config).',
      );
    }
    if (!config.database.multiAz) {
      acknowledge(
        this.database,
        'AwsSolutions-RDS3',
        'Staging runs single-AZ by decision 6; production is Multi-AZ (validated in config).',
      );
    }

    // ---- Database logins (decision 6; agreed with the backend lead) ----
    const masterSecret = this.database.secret;
    if (!masterSecret) throw new Error('the database has no master secret');
    // The logins are copied to the second region too: a database restored there from the
    // replicated backups holds these same passwords (review S11).
    const ownerSecret = new rds.DatabaseSecret(this, 'OwnerSecret', {
      username: DB_ROLES.owner,
      secretName: secretName(config, 'database/owner'),
      excludeCharacters: PASSWORD_EXCLUDED_CHARACTERS,
      replicaRegions: [{ region: config.backupRegion }],
    });
    const appLoginSecret = new rds.DatabaseSecret(this, 'AppLoginSecret', {
      username: DB_ROLES.appLogin,
      secretName: secretName(config, 'database/app'),
      // `masterarn` in the secret: the multi-user rotation alternates rent_app_login and
      // rent_app_login_clone, changing only passwords (the bootstrap creates both roles).
      masterSecret,
      excludeCharacters: PASSWORD_EXCLUDED_CHARACTERS,
      replicaRegions: [{ region: config.backupRegion }],
    });
    // A deleted stack never takes a login with it.
    const generatedMaster = this.database.node.tryFindChild('Secret');
    for (const secret of [ownerSecret, appLoginSecret, generatedMaster]) {
      if (secret instanceof secretsmanager.Secret) secret.applyRemovalPolicy(RemovalPolicy.RETAIN);
    }
    const owner = ownerSecret.attach(this.database);
    const appLogin = appLoginSecret.attach(this.database);
    this.databaseSecrets = { master: masterSecret, owner, appLogin };

    const rotationNetwork = {
      vpc: this.vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      securityGroups: [rotationSecurityGroup],
      excludeCharacters: PASSWORD_EXCLUDED_CHARACTERS,
    };
    const rotationPeriod = Duration.days(config.database.appPasswordRotationDays);
    appLogin.addRotationSchedule('Rotation', {
      hostedRotation: secretsmanager.HostedRotation.postgreSqlMultiUser({
        ...rotationNetwork,
        masterSecret,
        functionName: `rent-${config.name}-db-app-rotation`,
      }),
      automaticallyAfter: rotationPeriod,
    });
    owner.addRotationSchedule('Rotation', {
      hostedRotation: secretsmanager.HostedRotation.postgreSqlSingleUser({
        ...rotationNetwork,
        functionName: `rent-${config.name}-db-owner-rotation`,
      }),
      automaticallyAfter: rotationPeriod,
    });
    masterSecret.addRotationSchedule('Rotation', {
      hostedRotation: secretsmanager.HostedRotation.postgreSqlSingleUser({
        ...rotationNetwork,
        functionName: `rent-${config.name}-db-master-rotation`,
      }),
      automaticallyAfter: rotationPeriod,
    });

    // ---- Application secrets (M12 plan 4.5) ----
    const appSecrets = new Map<string, secretsmanager.ISecret>();
    for (const entry of secretsToCreate(config)) {
      const generated = entry.source.kind === 'generated';
      const secret = new secretsmanager.Secret(this, `Secret-${entry.name}`, {
        secretName: secretName(config, entry.name),
        description: generated
          ? `${entry.env}: generated once by CloudFormation`
          : `${entry.env}: set by hand before the provider is switched on (docs/runbooks/secrets-and-keys.md)`,
        generateSecretString: {
          passwordLength: generated ? entry.source.length : 32,
          excludePunctuation: true,
          includeSpace: false,
        },
        removalPolicy: RemovalPolicy.RETAIN,
        // A copy waits in the second region for a regional restore (review S11), unless a new
        // value would do: the blind-index key, the authenticator encryption key, the hashes and
        // every value a provider also holds cannot simply be regenerated.
        ...(entry.regenerable ? {} : { replicaRegions: [{ region: config.backupRegion }] }),
      });
      acknowledge(
        secret,
        'AwsSolutions-SMG4',
        generated
          ? 'Rotated by the runbook, not on a timer: each needs a key overlap or a re-index (docs/runbooks/secrets-and-keys.md).'
          : 'A provider issues this value; it is rotated at the provider and then here, by the runbook.',
      );
      appSecrets.set(entry.name, secret);
    }
    this.appSecrets = appSecrets;
    // Rotation variables: secrets a person creates by hand before listing them in config, so
    // they are only referenced here, by name. Each task's execution role may read only these.
    this.rotationSecrets = new Map(
      config.rotationVariables.map((variable) => [
        variable,
        secretsmanager.Secret.fromSecretNameV2(
          this,
          `Rotation-${variable}`,
          rotationSecretName(config, variable),
        ),
      ]),
    );

    // ---- Storage (decision 8; M12 plan 4.6) ----
    this.accessLogsBucket = accessLogBucket(this, 'AccessLogs', {
      bucketName: bucketName(config, 'access-logs', config.region),
      expireAfterDays: config.logRetentionDays,
    });
    const replicationRole = new iam.Role(this, 'ReplicationRole', {
      assumedBy: new iam.ServicePrincipal('s3.amazonaws.com'),
      description: 'Replicates the files and evidence buckets to the second region',
    });
    const replicaKey = kms.Key.fromKeyArn(this, 'ReplicaKey', props.replicaKeyArn);
    const replicaBucket = (purpose: 'files-replica' | 'evidence-replica') =>
      s3.Bucket.fromBucketAttributes(this, `${purpose}-ref`, {
        bucketName: bucketName(config, purpose, config.backupRegion),
        region: config.backupRegion,
        account: config.account,
      });
    const replicationTo = (destination: s3.IBucket): s3.ReplicationRule => ({
      destination,
      kmsKey: replicaKey,
      sseKmsEncryptedObjects: true,
      deleteMarkerReplication: true,
      priority: 1,
      filter: { prefix: '' },
    });

    const filesReplica = replicaBucket('files-replica');
    this.filesBucket = new s3.Bucket(this, 'Files', {
      ...BUCKET_BASE,
      bucketName: bucketName(config, 'files', config.region),
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: this.keys.storage,
      bucketKeyEnabled: true,
      serverAccessLogsBucket: this.accessLogsBucket,
      serverAccessLogsPrefix: 'files/',
      lifecycleRules: [
        {
          // M11 B6 and decision 8: exports are deleted after 7 days, every version.
          id: 'expire-data-protection-exports',
          prefix: 'data-protection-exports/',
          expiration: Duration.days(config.dataProtectionExportDays),
          noncurrentVersionExpiration: Duration.days(1),
        },
        { id: 'abort-incomplete-uploads', abortIncompleteMultipartUploadAfter: Duration.days(1) },
        {
          // Browser uploads are staged under uploads/ and the plain copy (location data and
          // all, M11 F10) is deleted by version once stored as evidence. Any version left behind
          // goes after a day. A housekeeping setting, not a retention rule.
          id: 'staged-uploads-old-versions',
          prefix: 'uploads/',
          noncurrentVersionExpiration: Duration.days(1),
        },
      ],
      // Browsers upload straight to the bucket through presigned posts (CLAUDE.md section 10).
      cors: [
        {
          allowedOrigins: [config.hostnames.web, config.hostnames.tenant].map(
            (h) => `https://${h}`,
          ),
          allowedMethods: [s3.HttpMethods.POST, s3.HttpMethods.GET, s3.HttpMethods.HEAD],
          allowedHeaders: ['*'],
          maxAge: 3000,
        },
      ],
      replicationRole,
      replicationRules: [replicationTo(filesReplica)],
    });

    const evidenceReplica = replicaBucket('evidence-replica');
    this.evidenceBucket = new s3.Bucket(this, 'Evidence', {
      ...BUCKET_BASE,
      bucketName: bucketName(config, 'evidence', config.region),
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: this.keys.storage,
      bucketKeyEnabled: true,
      serverAccessLogsBucket: this.accessLogsBucket,
      serverAccessLogsPrefix: 'evidence/',
      objectLockEnabled: true,
      // data_retention.financial_and_notices: 6 years, UNVERIFIED (config/*.ts).
      objectLockDefaultRetention: s3.ObjectLockRetention.governance(
        Duration.days(365 * config.evidence.defaultRetentionYears),
      ),
      replicationRole,
      replicationRules: [replicationTo(evidenceReplica)],
    });
    this.evidenceBucket.addToResourcePolicy(evidenceBypassDeny(config, this.evidenceBucket));
    breakGlassRoles(this, config);
    auditTrail(this, config, {
      logsKey: this.keys.logs,
      accessLogs: this.accessLogsBucket,
      evidence: [this.evidenceBucket, evidenceReplica],
    });

    // What a restore needs to recreate the instance in place (review S14; backup-restore.md).
    const output = (id: string, value: string, description: string) =>
      new CfnOutput(this, `Output-${id}`, { key: id, value, description });
    output(
      'DatabaseInstanceId',
      this.database.instanceIdentifier,
      'The instance a restore replaces',
    );
    output('DatabaseSubnetGroup', subnetGroup.subnetGroupName, 'restore --db-subnet-group-name');
    output(
      'DatabaseSecurityGroup',
      this.databaseSecurityGroup.securityGroupId,
      'restore --vpc-security-group-ids',
    );
    output(
      'DatabaseParameterGroup',
      parameterGroup.bindToInstance({}).parameterGroupName,
      'restore --db-parameter-group-name',
    );
    output('DatabaseKey', this.keys.database.keyArn, 'The key the instance and its snapshots use');
    output('FieldEncryptionKey', this.fieldKeyArn, 'KMS_KEY_ID of the api and worker');
    this.evidenceBucket.addToResourcePolicy(evidenceIfNoneMatchRequired(this.evidenceBucket));

    for (const [source, destination] of [
      [this.filesBucket, filesReplica],
      [this.evidenceBucket, evidenceReplica],
    ] as const) {
      source.grantReplicationPermission(replicationRole, {
        sourceDecryptionKey: this.keys.storage,
        destinations: [{ bucket: destination, encryptionKey: replicaKey }],
      });
    }
    // Object Lock: each version is replicated with its retention and legal hold.
    replicationRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['s3:GetObjectRetention', 's3:GetObjectLegalHold'],
        resources: [this.evidenceBucket.arnForObjects('*')],
      }),
    );
    const replicaArn = (purpose: 'files-replica' | 'evidence-replica') =>
      `Resource::arn:<AWS::Partition>:s3:::${bucketName(config, purpose, config.backupRegion)}/*`;
    for (const finding of [
      'Action::kms:GenerateDataKey*',
      'Action::kms:ReEncrypt*',
      sameStackArnFinding(this.filesBucket),
      sameStackArnFinding(this.evidenceBucket),
      replicaArn('files-replica'),
      replicaArn('evidence-replica'),
    ]) {
      acknowledge(
        replicationRole,
        `AwsSolutions-IAM5[${finding}]`,
        'S3 replication reads every version of the two source buckets and writes the same keys to their replicas, re-encrypting with the replica key.',
      );
    }
  }

  /**
   * The zones the VPC uses, named from the region rather than looked up: synth makes no AWS calls
   * (ADR-015). Every region has zones a and b.
   */
  override get availabilityZones(): string[] {
    return this.zones;
  }
}

/**
 * The break-glass roles named in config (decision 8): the only principals the evidence buckets
 * let bypass governance retention, so counsel's answer on `data_retention.financial_and_notices`
 * can shorten it. They can read and change retention, never delete (CLAUDE.md section 6).
 * Only a person signed in through IAM Identity Center with the `BreakGlass` permission set may
 * assume one (docs/runbooks/aws-setup.md; docs/runbooks/break-glass.md).
 */
function breakGlassRoles(stack: Stack, config: EnvironmentConfig): void {
  const evidence = [
    bucketName(config, 'evidence', config.region),
    bucketName(config, 'evidence-replica', config.backupRegion),
  ].map((name) => `arn:${PARTITION}:s3:::${name}`);
  for (const roleName of config.evidence.breakGlassRoleNames) {
    const role = new iam.Role(stack, `BreakGlass-${roleName}`, {
      roleName,
      description: 'Break glass: change Object Lock retention on evidence after counsel answers',
      maxSessionDuration: Duration.hours(1),
      assumedBy: new iam.AccountRootPrincipal().withConditions({
        ArnLike: {
          'aws:PrincipalArn': `arn:${PARTITION}:iam::${config.account}:role/aws-reserved/sso.amazonaws.com/*AWSReservedSSO_BreakGlass_*`,
        },
      }),
    });
    addStatementWithReason(role, {
      sid: 'EvidenceRetention',
      actions: [
        's3:BypassGovernanceRetention',
        's3:PutObjectRetention',
        's3:GetObjectRetention',
        's3:GetObject',
        's3:GetObjectVersion',
      ],
      resources: evidence.map((arn) => `${arn}/*`),
      reason: 'Retention is set per object version, on any evidence object; no delete is granted.',
    });
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'ListEvidence',
        actions: ['s3:ListBucket', 's3:ListBucketVersions', 's3:GetBucketObjectLockConfiguration'],
        resources: evidence,
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: 'EvidenceKeys',
        actions: ['kms:Decrypt'],
        resources: [`arn:${PARTITION}:kms:*:${config.account}:key/*`],
        conditions: {
          StringLike: { 'kms:ViaService': ['s3.*.amazonaws.com'] },
        },
      }),
    );
    acknowledge(
      role,
      `AwsSolutions-IAM5[Resource::arn:${PARTITION}:kms:*:${config.account}:key/*]`,
      'Decrypt only through S3, to read the evidence objects in either region; the keys are created in other stacks and regions.',
    );
  }
}

/**
 * CloudTrail: a durable record of who changed AWS, who signed in (the Admin and BreakGlass
 * permission sets included), who assumed a role and who read a secret. Event history alone keeps
 * management events 90 days. One multi-Region trail per account, read and write management
 * events, log-file validation, encrypted with the logs key, in a bucket of its own that keeps
 * `cloudTrailRetentionDays` (a product setting). Plus the evidence buckets' object-level writes,
 * attempts included, so every retention change and delete attempt is traceable; write-only keeps
 * the data events few. An organization trail from the management account would also be out of a
 * member account's admins' reach; this one needs no hand steps.
 */
function auditTrail(
  stack: Stack,
  config: EnvironmentConfig,
  props: { logsKey: kms.Key; accessLogs: s3.IBucket; evidence: readonly s3.IBucket[] },
): cloudtrail.Trail {
  const trailName = `rent-${config.name}`;
  const trailArn = `arn:${PARTITION}:cloudtrail:${config.region}:${config.account}:trail/${trailName}`;
  props.logsKey.addToResourcePolicy(
    new iam.PolicyStatement({
      sid: 'CloudTrailEncryptsItsLogs',
      principals: [new iam.ServicePrincipal('cloudtrail.amazonaws.com')],
      actions: ['kms:GenerateDataKey*'],
      resources: ['*'],
      conditions: {
        StringEquals: { 'aws:SourceArn': trailArn },
        StringLike: {
          'kms:EncryptionContext:aws:cloudtrail:arn': `arn:${PARTITION}:cloudtrail:*:${config.account}:trail/*`,
        },
      },
    }),
  );
  props.logsKey.addToResourcePolicy(
    new iam.PolicyStatement({
      sid: 'CloudTrailDescribesTheKey',
      principals: [new iam.ServicePrincipal('cloudtrail.amazonaws.com')],
      actions: ['kms:DescribeKey'],
      resources: ['*'],
      conditions: { StringEquals: { 'aws:SourceArn': trailArn } },
    }),
  );
  const bucket = new s3.Bucket(stack, 'TrailLogs', {
    ...BUCKET_BASE,
    bucketName: bucketName(config, 'cloudtrail', config.region),
    encryption: s3.BucketEncryption.KMS,
    encryptionKey: props.logsKey,
    bucketKeyEnabled: true,
    serverAccessLogsBucket: props.accessLogs,
    serverAccessLogsPrefix: 'cloudtrail/',
    lifecycleRules: [
      {
        id: 'expire-trail-logs',
        expiration: Duration.days(config.cloudTrailRetentionDays),
        noncurrentVersionExpiration: Duration.days(30),
        abortIncompleteMultipartUploadAfter: Duration.days(1),
      },
    ],
  });
  const trail = new cloudtrail.Trail(stack, 'Trail', {
    trailName,
    bucket,
    encryptionKey: props.logsKey,
    isMultiRegionTrail: true,
    includeGlobalServiceEvents: true,
    managementEvents: cloudtrail.ReadWriteType.ALL,
    enableFileValidation: true,
    sendToCloudWatchLogs: false,
  });
  trail.addS3EventSelector(
    props.evidence.map((b) => ({ bucket: b })),
    { readWriteType: cloudtrail.ReadWriteType.WRITE_ONLY, includeManagementEvents: false },
  );
  return trail;
}
