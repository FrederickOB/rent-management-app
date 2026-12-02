import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { production } from '../config/production';
import { staging } from '../config/staging';
import { DB_ROLES } from '../lib/app-contract';
import { only, resourcesOf, synth } from './synth';

describe('M12 decision 6 RDS in production: 30-day backups, Multi-AZ, deletion protection, encryption', () => {
  const { templates, stacks } = synth(production);

  it('keeps 30 days of backups, runs Multi-AZ, refuses deletion and encrypts with its own key', () => {
    templates.data.hasResourceProperties('AWS::RDS::DBInstance', {
      BackupRetentionPeriod: 30,
      MultiAZ: true,
      DeletionProtection: true,
      StorageEncrypted: true,
      KmsKeyId: { 'Fn::GetAtt': [Match.stringLikeRegexp('^DatabaseKey'), 'Arn'] },
      PubliclyAccessible: false,
      EnablePerformanceInsights: true,
    });
    templates.data.hasResource('AWS::RDS::DBInstance', { DeletionPolicy: 'Snapshot' });
  });

  it('copies automated backups to the second region with the replica key', () => {
    const [, instance] = only(resourcesOf(templates.data, 'AWS::RDS::DBInstance'));
    expect(instance.Properties?.AutomaticBackupReplicationRegion).toBe(production.backupRegion);
    expect(instance.Properties?.AutomaticBackupReplicationRetentionPeriod).toBe(30);
    expect(instance.Properties?.AutomaticBackupReplicationKmsKeyId).toBeDefined();
  });

  it('sets the parameters close to local: UTC, slow statements at 1 s without their values, pg_stat_statements, TLS', () => {
    templates.data.hasResourceProperties('AWS::RDS::DBParameterGroup', {
      Parameters: Match.objectLike({
        timezone: 'UTC',
        log_timezone: 'UTC',
        log_min_duration_statement: '1000',
        log_parameter_max_length: '0',
        shared_preload_libraries: 'pg_stat_statements',
        'rds.force_ssl': '1',
      }),
    });
  });

  it('review N2: no statement text that could carry a password literal is logged or kept', () => {
    for (const config of [production, staging]) {
      synth(config).templates.data.hasResourceProperties('AWS::RDS::DBParameterGroup', {
        Parameters: Match.objectLike({
          'pg_stat_statements.track_utility': '0',
          log_statement: 'none',
          log_min_error_statement: 'panic',
          log_parameter_max_length: '0',
          log_parameter_max_length_on_error: '0',
        }),
      });
    }
  });

  it('lives in the isolated subnets, reachable only from the api, the worker, the migration task and rotation', () => {
    const dbGroup = stacks.data.databaseSecurityGroup;
    const dbGroupId = stacks.data.resolve(dbGroup.securityGroupId) as {
      'Fn::GetAtt': [string, string];
    };
    const logicalId = dbGroupId['Fn::GetAtt'][0];
    // No address range may reach it, in any stack.
    for (const template of [templates.data, templates.app]) {
      for (const [, rule] of resourcesOf(template, 'AWS::EC2::SecurityGroupIngress')) {
        expect(rule.Properties?.CidrIp).toBeUndefined();
        expect(rule.Properties?.CidrIpv6).toBeUndefined();
      }
    }
    const [, group] = only(
      resourcesOf(templates.data, 'AWS::EC2::SecurityGroup').filter(([id]) => id === logicalId),
    );
    expect(group.Properties?.SecurityGroupIngress).toBeUndefined();
    // Data: the migration task and secret rotation. App: the api and the worker.
    const sourcesInData = resourcesOf(templates.data, 'AWS::EC2::SecurityGroupIngress')
      .filter(([, r]) => JSON.stringify(r.Properties?.GroupId).includes(logicalId))
      .map(([, r]) => JSON.stringify(r.Properties?.SourceSecurityGroupId));
    expect(sourcesInData).toHaveLength(2);
    expect(sourcesInData.join()).toMatch(/MigrationSg/);
    expect(sourcesInData.join()).toMatch(/RotationSg/);
    // In the App stack, selected by the database's security group (as the App stack refers to
    // it), not by name: exactly the api's and the worker's groups.
    const dbGroupInApp = JSON.stringify(stacks.app.resolve(dbGroup.securityGroupId));
    const intoDatabaseFromApp = resourcesOf(templates.app, 'AWS::EC2::SecurityGroupIngress')
      .filter(([, r]) => JSON.stringify(r.Properties?.GroupId) === dbGroupInApp)
      .map(([, r]) => JSON.stringify(r.Properties?.SourceSecurityGroupId))
      .sort();
    const expected = ['api', 'worker']
      .map((process) =>
        JSON.stringify(
          stacks.app.resolve(stacks.app.securityGroups.get(process as 'api')!.securityGroupId),
        ),
      )
      .sort();
    expect(intoDatabaseFromApp).toEqual(expected);
    for (const [, rule] of resourcesOf(templates.app, 'AWS::EC2::SecurityGroupIngress')) {
      if (JSON.stringify(rule.Properties?.GroupId) !== dbGroupInApp) continue;
      expect(rule.Properties).toMatchObject({ FromPort: 5432, ToPort: 5432, IpProtocol: 'tcp' });
    }
    templates.data.hasResourceProperties('AWS::RDS::DBSubnetGroup', {
      SubnetIds: Match.arrayWith([{ Ref: Match.stringLikeRegexp('Vpcdatabase') }]),
    });
  });

  it('rotates rent_app_login with the multi-user strategy, so the previous login stays valid', () => {
    const [, secret] = only(
      resourcesOf(templates.data, 'AWS::SecretsManager::Secret').filter(
        ([, r]) => r.Properties?.Name === '/production/rent/database/app',
      ),
    );
    // `masterarn` in the template is what lets the rotation clone and alternate the login.
    expect(JSON.stringify(secret)).toContain(`"username\\":\\"${DB_ROLES.appLogin}`);
    expect(JSON.stringify(secret)).toContain('masterarn');
    templates.data.hasResourceProperties('AWS::SecretsManager::RotationSchedule', {
      HostedRotationLambda: Match.objectLike({
        RotationType: 'PostgreSQLMultiUser',
        MasterSecretArn: Match.anyValue(),
      }),
      RotationRules: { ScheduleExpression: 'rate(30 days)' },
    });
  });

  it('keeps every database secret if its stack is deleted', () => {
    for (const [, secret] of resourcesOf(templates.data, 'AWS::SecretsManager::Secret')) {
      expect(secret.DeletionPolicy).toBe('Retain');
    }
  });

  it('restarts the api and the worker weekly, inside the rotation period', () => {
    const schedules = resourcesOf(templates.app, 'AWS::Scheduler::Schedule');
    expect(schedules.map(([, s]) => s.Properties?.Name).sort()).toEqual([
      'rent-production-restart-api',
      'rent-production-restart-worker',
    ]);
    for (const [, schedule] of schedules) {
      expect(schedule.Properties?.ScheduleExpression).toBe(production.forcedRedeployCron);
      const target = JSON.stringify(schedule.Properties?.Target);
      expect(target).toContain(':scheduler:::aws-sdk:ecs:updateService');
      expect(target).toContain('\\"ForceNewDeployment\\":true');
    }
    expect(production.database.appPasswordRotationDays).toBeGreaterThan(7);
  });
});

describe('M12 review: the database version, restore outputs and protection', () => {
  it('pins the major version only; RDS applies minor versions', () => {
    for (const config of [production, staging]) {
      synth(config).templates.data.hasResourceProperties('AWS::RDS::DBInstance', {
        EngineVersion: '18',
        AutoMinorVersionUpgrade: true,
      });
    }
  });

  it('review S14: the Data stack outputs what a restore needs', () => {
    const { templates } = synth(production);
    const outputs = Object.keys(templates.data.toJSON().Outputs ?? {});
    for (const name of [
      'DatabaseInstanceId',
      'DatabaseSubnetGroup',
      'DatabaseSecurityGroup',
      'DatabaseParameterGroup',
      'DatabaseKey',
      'FieldEncryptionKey',
    ]) {
      expect(outputs).toContain(name);
    }
    templates.data.hasResourceProperties('AWS::RDS::DBSubnetGroup', {
      DBSubnetGroupName: 'rent-production-database',
    });
    templates.data.hasResourceProperties('AWS::RDS::DBParameterGroup', {
      DBParameterGroupName: 'rent-production-postgres18',
    });
    const appOutputs = Object.keys(synth(production).templates.app.toJSON().Outputs ?? {});
    expect(appOutputs).toEqual(expect.arrayContaining(['ApiTaskDefinition', 'ApiSecurityGroup']));
    const clusterOutputs = Object.keys(synth(production).templates.cluster.toJSON().Outputs ?? {});
    expect(clusterOutputs).toEqual(
      expect.arrayContaining(['BootstrapTaskDefinition', 'MigrationTaskDefinition', 'TaskSubnets']),
    );
  });

  it('production protects every stack from deletion, the Cluster and App stacks included', () => {
    const { stacks } = synth(production);
    for (const stack of [
      stacks.dns,
      stacks.backup,
      stacks.pipeline,
      stacks.data,
      stacks.edge,
      stacks.cluster,
      stacks.app,
    ]) {
      expect(stack.terminationProtection, stack.stackName).toBe(true);
    }
  });
});

describe('M12 decision 6 RDS in staging: single-AZ and 7 days of backups', () => {
  it('runs a smaller single-AZ instance with 7-day backups and no backup copy', () => {
    const { templates } = synth(staging);
    templates.data.hasResourceProperties('AWS::RDS::DBInstance', {
      BackupRetentionPeriod: 7,
      MultiAZ: false,
      StorageEncrypted: true,
      DBInstanceClass: 'db.t4g.small',
    });
    const [, instance] = only(resourcesOf(templates.data, 'AWS::RDS::DBInstance'));
    expect(instance.Properties?.AutomaticBackupReplicationRegion).toBeUndefined();
  });
});
