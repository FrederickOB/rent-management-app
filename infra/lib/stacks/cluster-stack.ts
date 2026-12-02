import { CfnOutput, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as servicediscovery from 'aws-cdk-lib/aws-servicediscovery';
import type { Construct } from 'constructs';
import type { EnvironmentConfig } from '../../config';
import { COMMANDS, INTERNAL_NAMESPACE } from '../app-contract';
import { processTask } from '../fargate';
import { clusterName } from '../names';
import {
  dbBootstrapEnvironment,
  type EnvironmentInputs,
  migrationEnvironment,
} from '../task-environment';
import type { DataStack } from './data-stack';
import type { PipelineStack } from './pipeline-stack';

export interface ClusterStackProps extends StackProps {
  readonly config: EnvironmentConfig;
  readonly data: DataStack;
  readonly pipeline: PipelineStack;
  readonly inputs: EnvironmentInputs;
  /** The release being deployed: an image tag (the commit), from `-c imageTag=`. */
  readonly imageTag: string;
}

/**
 * The ECS cluster, its internal namespace, and the one-off tasks that run before the services
 * roll (M12 plan 4.4 and 4.7): the migration, with the `rent_owner` secret only, and the
 * bootstrap of a new database instance, with the master secret. The deploy workflow deploys this
 * stack with the new image tag, runs the migration to completion, and only then deploys the
 * services in the App stack.
 */
export class ClusterStack extends Stack {
  readonly cluster: ecs.Cluster;
  readonly namespace: servicediscovery.PrivateDnsNamespace;

  constructor(scope: Construct, id: string, props: ClusterStackProps) {
    super(scope, id, props);
    const { config, data, pipeline } = props;

    this.cluster = new ecs.Cluster(this, 'Cluster', {
      clusterName: clusterName(config),
      vpc: data.vpc,
      containerInsightsV2: ecs.ContainerInsights.ENABLED,
    });
    this.namespace = new servicediscovery.PrivateDnsNamespace(this, 'Namespace', {
      name: INTERNAL_NAMESPACE,
      vpc: data.vpc,
      description: 'Internal service names (the same in every environment)',
    });

    const apiRepository = pipeline.repositories.get('api');
    if (!apiRepository) throw new Error('the api repository is missing');
    const image = ecs.ContainerImage.fromEcrRepository(apiRepository, props.imageTag);

    const oneOff = (
      process: 'migration' | 'db-bootstrap',
      run: { readonly command: readonly string[]; readonly workingDirectory?: string },
      env: ReturnType<typeof migrationEnvironment>,
      roleNames?: { task: string; execution: string },
    ) => {
      const logGroup = new logs.LogGroup(this, `Logs-${process}`, {
        logGroupName: `/rent/${config.name}/${process}`,
        retention: config.logRetentionDays,
        encryptionKey: data.keys.logs,
        removalPolicy: RemovalPolicy.RETAIN,
      });
      const assumedBy = new iam.ServicePrincipal('ecs-tasks.amazonaws.com');
      return processTask(this, `Task-${process}`, {
        config,
        process,
        image,
        cpu: config.services.migration.cpu,
        memoryMiB: config.services.migration.memoryMiB,
        env,
        logGroup,
        command: run.command,
        ...(run.workingDirectory ? { workingDirectory: run.workingDirectory } : {}),
        // Named, so the deploy role can pass exactly these to RunTask.
        ...(roleNames
          ? {
              taskRole: new iam.Role(this, `${process}-TaskRole`, {
                roleName: roleNames.task,
                assumedBy,
                description: `The ${process} task: no AWS permissions beyond its own secrets`,
              }),
              executionRole: new iam.Role(this, `${process}-ExecutionRole`, {
                roleName: roleNames.execution,
                assumedBy,
                description: `Pulls the api image and reads the ${process} task's secrets`,
              }),
            }
          : {}),
      });
    };

    const migration = oneOff('migration', COMMANDS.migration, migrationEnvironment(props.inputs), {
      task: `rent-${config.name}-migration-task`,
      execution: `rent-${config.name}-migration-execution`,
    });
    // Run by the deploy workflow before the first migration of a new environment only (no
    // released tag yet), and by a person after restoring into a new instance.
    const bootstrap = oneOff(
      'db-bootstrap',
      COMMANDS.dbBootstrap,
      dbBootstrapEnvironment(props.inputs),
      {
        task: `rent-${config.name}-db-bootstrap-task`,
        execution: `rent-${config.name}-db-bootstrap-execution`,
      },
    );

    const privateSubnets = data.vpc.selectSubnets({
      subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
    });
    new CfnOutput(this, 'ClusterName', { value: this.cluster.clusterName });
    new CfnOutput(this, 'MigrationTaskDefinition', { value: migration.taskDefinitionArn });
    new CfnOutput(this, 'BootstrapTaskDefinition', { value: bootstrap.taskDefinitionArn });
    new CfnOutput(this, 'TaskSubnets', { value: privateSubnets.subnetIds.join(',') });
    new CfnOutput(this, 'TaskSecurityGroup', {
      value: data.migrationSecurityGroup.securityGroupId,
    });
  }
}
