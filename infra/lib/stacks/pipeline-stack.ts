import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as iam from 'aws-cdk-lib/aws-iam';
import type { Construct } from 'constructs';
import type { EnvironmentConfig } from '../../config';
import {
  BUILT_IMAGES,
  MIRRORED_IMAGES,
  type BuiltImage,
  type MirroredImage,
  repositoryName,
} from '../app-contract';
import { addStatementWithReason, PARTITION } from '../common';
import {
  bucketName,
  clusterName,
  deployRoleName,
  releasedTagParameter,
  stackNames,
} from '../names';

export interface PipelineStackProps extends StackProps {
  readonly config: EnvironmentConfig;
}

const GITHUB_ISSUER = 'token.actions.githubusercontent.com';
/** The services the deploy workflow's `restart` input may restart (infra/deploy/restart.sh). */
export const RESTARTABLE_SERVICES = ['api', 'worker', 'web', 'links'] as const;
/** The CDK bootstrap's default qualifier (`cdk bootstrap` without --qualifier). */
const CDK_QUALIFIER = 'hnb659fds';

/**
 * What the deploy pipeline needs in the account (decision 9): the image repositories and the
 * roles GitHub Actions assumes through OIDC, with no long-lived keys anywhere (decision 4).
 *
 * The roles trust a customised OIDC subject (repo, context and ref; docs/runbooks/aws-setup.md),
 * so the deploy role can be assumed only by a job on `main` running in this environment's GitHub
 * environment, and the read-only diff role only by a pull request's job.
 */
export class PipelineStack extends Stack {
  readonly repositories: ReadonlyMap<BuiltImage | MirroredImage, ecr.Repository>;
  readonly deployRole: iam.Role;

  constructor(scope: Construct, id: string, props: PipelineStackProps) {
    super(scope, id, props);
    const { config } = props;
    const names = stackNames(config);

    const repositories = new Map<BuiltImage | MirroredImage, ecr.Repository>();
    for (const image of [...BUILT_IMAGES, ...(Object.keys(MIRRORED_IMAGES) as MirroredImage[])]) {
      if (image === 'fake-providers' && config.localStackServices === null) continue;
      if (image === 'mailpit' && config.localStackServices === null) continue;
      repositories.set(
        image,
        new ecr.Repository(this, `Repo-${image}`, {
          repositoryName: repositoryName(image),
          // Decision 9: every image scanned on push; a tag names one image for ever.
          imageScanOnPush: true,
          imageTagMutability: ecr.TagMutability.IMMUTABLE,
          encryption: ecr.RepositoryEncryption.KMS,
          removalPolicy: RemovalPolicy.RETAIN,
          lifecycleRules: [
            {
              // The api and worker images are about 2 GB each (images agent, M12a).
              description: 'Keep the last 30 images: enough to roll back to any recent release',
              maxImageCount: 30,
            },
          ],
        }),
      );
    }
    this.repositories = repositories;

    const provider = new iam.OidcProviderNative(this, 'GitHubOidc', {
      url: `https://${GITHUB_ISSUER}`,
      clientIds: ['sts.amazonaws.com'],
    });
    const repo = `repo:${config.github.owner}/${config.github.repository}`;

    this.deployRole = new iam.Role(this, 'DeployRole', {
      roleName: deployRoleName(config),
      description: `GitHub Actions: deploys ${config.name} from main, in the ${config.github.environment} environment`,
      // A first production deploy (Multi-AZ database, CloudFront) can take well over two hours.
      maxSessionDuration: Duration.hours(4),
      assumedBy: new iam.WebIdentityPrincipal(provider.oidcProviderArn, {
        StringEquals: {
          [`${GITHUB_ISSUER}:aud`]: 'sts.amazonaws.com',
          [`${GITHUB_ISSUER}:sub`]: `${repo}:environment:${config.github.environment}:ref:refs/heads/main`,
        },
      }),
    });
    const diffRole = new iam.Role(this, 'DiffRole', {
      roleName: `rent-${config.name}-diff`,
      description: 'GitHub Actions: read-only `cdk diff` on pull requests that touch infra/',
      maxSessionDuration: Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(provider.oidcProviderArn, {
        StringEquals: { [`${GITHUB_ISSUER}:aud`]: 'sts.amazonaws.com' },
        StringLike: { [`${GITHUB_ISSUER}:sub`]: `${repo}:pull_request:ref:refs/pull/*` },
      }),
    });

    const account = config.account;
    const region = config.region;
    const arn = (service: string, rest: string, inRegion: string = region) =>
      `arn:${PARTITION}:${service}:${inRegion}:${account}:${rest}`;
    const bootstrapRole = (kind: string) =>
      `arn:${PARTITION}:iam::${account}:role/cdk-${CDK_QUALIFIER}-${kind}-role-${account}-*`;
    const stackArns = [arn('cloudformation', `stack/Rent-${title(config)}-*/*`, '*')];
    const releasedTag = arn('ssm', `parameter${releasedTagParameter(config)}`);
    const cluster = clusterName(config);

    // cdk deploy works through the bootstrap roles, one per region (primary, second, us-east-1).
    addStatementWithReason(this.deployRole, {
      sid: 'CdkBootstrapRoles',
      actions: ['sts:AssumeRole', 'sts:TagSession'],
      resources: ['deploy', 'file-publishing', 'image-publishing', 'lookup'].map(bootstrapRole),
      reason:
        'The CDK bootstrap roles end in their region; these four kinds, in this account only.',
    });
    // The diff role reads deployed templates and nothing else (review S1): no CDK lookup role,
    // whose ReadOnlyAccess would let any branch's pull request read logs and resolved settings.
    // `cdk diff --no-change-set` falls back to these credentials for GetTemplate.
    for (const role of [this.deployRole, diffRole]) {
      addStatementWithReason(role, {
        sid: 'ReadTheStacks',
        actions: [
          'cloudformation:DescribeStacks',
          'cloudformation:GetTemplate',
          'cloudformation:GetTemplateSummary',
          'cloudformation:ListStackResources',
        ],
        resources: stackArns,
        reason:
          "This environment's stacks only, in its three regions; stack ids end in a generated suffix.",
      });
    }
    diffRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'ReadTheReleasedTag',
        actions: ['ssm:GetParameter'],
        resources: [releasedTag],
      }),
    );

    // Images: built in the workflow, pushed here (decision 9).
    addStatementWithReason(this.deployRole, {
      sid: 'EcrLogin',
      actions: ['ecr:GetAuthorizationToken'],
      resources: ['*'],
      reason: 'ecr:GetAuthorizationToken has no resource; it only lets docker log in.',
    });
    this.deployRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'EcrPush',
        actions: [
          'ecr:BatchCheckLayerAvailability',
          'ecr:InitiateLayerUpload',
          'ecr:UploadLayerPart',
          'ecr:CompleteLayerUpload',
          'ecr:PutImage',
          'ecr:BatchGetImage',
          'ecr:DescribeImages',
          'ecr:DescribeImageScanFindings',
        ],
        resources: [...repositories.values()].map((r) => r.repositoryArn),
      }),
    );

    // The migration task, run before the services roll (M12 plan 4.7).
    // The bootstrap runs once, before a new environment's first migration (infra/deploy/migrate.sh).
    const oneOffTasks = ['migration', 'db-bootstrap'];
    addStatementWithReason(this.deployRole, {
      sid: 'RunTheOneOffTasks',
      actions: ['ecs:RunTask'],
      resources: oneOffTasks.map((task) =>
        arn('ecs', `task-definition/rent-${config.name}-${task}:*`),
      ),
      conditions: { ArnEquals: { 'ecs:cluster': arn('ecs', `cluster/${cluster}`) } },
      reason:
        'Any revision of the migration and bootstrap task families, and only on this cluster.',
    });
    addStatementWithReason(this.deployRole, {
      sid: 'StopAStuckMigration',
      actions: ['ecs:StopTask'],
      resources: [arn('ecs', `task/${cluster}/*`)],
      conditions: { ArnEquals: { 'ecs:cluster': arn('ecs', `cluster/${cluster}`) } },
      reason:
        'migrate.sh stops a migration that outlives its wait, so no second one runs beside it; task ids are generated.',
    });
    addStatementWithReason(this.deployRole, {
      sid: 'WatchTheMigrationAndServices',
      actions: ['ecs:DescribeTasks', 'ecs:DescribeServices'],
      resources: [arn('ecs', `task/${cluster}/*`), arn('ecs', `service/${cluster}/*`)],
      reason: "Read-only, on this cluster's tasks and services, whose ids are generated.",
    });
    // On-demand rolling restart (deploy.yml `restart`): a rotated secret reaches a task only when
    // it starts. These four services by name, nothing else.
    this.deployRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'RestartTheServices',
        actions: ['ecs:UpdateService'],
        resources: RESTARTABLE_SERVICES.map((service) =>
          arn('ecs', `service/${cluster}/${service}`),
        ),
      }),
    );
    this.deployRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'PassTheMigrationRoles',
        actions: ['iam:PassRole'],
        resources: oneOffTasks.flatMap((task) => [
          `arn:${PARTITION}:iam::${account}:role/rent-${config.name}-${task}-task`,
          `arn:${PARTITION}:iam::${account}:role/rent-${config.name}-${task}-execution`,
        ]),
        conditions: { StringEquals: { 'iam:PassedToService': 'ecs-tasks.amazonaws.com' } },
      }),
    );
    addStatementWithReason(this.deployRole, {
      sid: 'ReadTheOneOffLogs',
      actions: ['logs:GetLogEvents', 'logs:FilterLogEvents'],
      resources: oneOffTasks.map((task) => arn('logs', `log-group:/rent/${config.name}/${task}:*`)),
      reason:
        "The one-off tasks' log streams, so a failed migration or bootstrap shows its output.",
    });
    this.deployRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'ReleasedTag',
        actions: ['ssm:GetParameter', 'ssm:PutParameter'],
        resources: [releasedTag],
      }),
    );

    // The tenant web build (M12 plan 4.3), uploaded to its bucket and invalidated.
    const tenantBucket = `arn:${PARTITION}:s3:::${bucketName(config, 'tenant-web', 'us-east-1')}`;
    addStatementWithReason(this.deployRole, {
      sid: 'TenantWebUpload',
      actions: ['s3:ListBucket', 's3:PutObject', 's3:DeleteObject', 's3:GetObject'],
      resources: [tenantBucket, `${tenantBucket}/*`],
      reason: "The tenant web build's own bucket: every file of the build is replaced on release.",
    });
    addStatementWithReason(this.deployRole, {
      sid: 'TenantWebInvalidation',
      actions: ['cloudfront:CreateInvalidation', 'cloudfront:GetInvalidation'],
      resources: [`arn:${PARTITION}:cloudfront::${account}:distribution/*`],
      reason:
        'Invalidations only; the distribution id is generated in the Edge stack, another region.',
    });

    new CfnOutput(this, 'DeployRoleArn', { value: this.deployRole.roleArn });
    new CfnOutput(this, 'DiffRoleArn', { value: diffRole.roleArn });
    new CfnOutput(this, 'Stacks', { value: Object.values(names).join(' ') });
  }
}

const title = (config: EnvironmentConfig): string =>
  config.name === 'production' ? 'Production' : 'Staging';
