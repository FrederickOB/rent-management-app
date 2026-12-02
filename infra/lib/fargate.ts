import { Duration, Size } from 'aws-cdk-lib';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import type * as iam from 'aws-cdk-lib/aws-iam';
import type * as logs from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import type { EnvironmentConfig } from '../config';
import {
  DROP_ALL_CAPABILITIES,
  type Process,
  READ_ONLY_ROOT,
  WRITABLE_ROOT_REASONS,
} from './app-contract';
import { acknowledge } from './common';
import type { TaskEnvironment } from './task-environment';

export interface ProcessTaskProps {
  readonly config: EnvironmentConfig;
  readonly process: Process;
  readonly image: ecs.ContainerImage;
  readonly cpu: number;
  readonly memoryMiB: number;
  readonly env: TaskEnvironment;
  readonly logGroup: logs.ILogGroup;
  readonly ports?: readonly number[];
  readonly command?: readonly string[];
  readonly workingDirectory?: string;
  readonly entryPoint?: readonly string[];
  readonly healthCheck?: ecs.HealthCheck;
  readonly taskRole?: iam.IRole;
  readonly executionRole?: iam.IRole;
}

/**
 * One process's Fargate task definition (decision 3; M12 plan 4.3): arm64, a read-only root
 * filesystem with an empty task-local volume at each path the process writes, its own log group,
 * its own task role, and only its own secrets, which ECS reads from Secrets Manager at start.
 */
export function processTask(
  scope: Construct,
  id: string,
  props: ProcessTaskProps,
): ecs.FargateTaskDefinition {
  const task = new ecs.FargateTaskDefinition(scope, id, {
    family: `rent-${props.config.name}-${props.process}`,
    cpu: props.cpu,
    memoryLimitMiB: props.memoryMiB,
    runtimePlatform: {
      cpuArchitecture: ecs.CpuArchitecture.ARM64,
      operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
    },
    ...(props.taskRole ? { taskRole: props.taskRole } : {}),
    ...(props.executionRole ? { executionRole: props.executionRole } : {}),
  });
  const readOnlyPaths = READ_ONLY_ROOT[props.process];
  if (readOnlyPaths === undefined && !WRITABLE_ROOT_REASONS[props.process])
    throw new Error(`${props.process} needs a read-only root or a reason not to have one`);
  const secrets: Record<string, ecs.Secret> = {};
  for (const [name, ref] of Object.entries(props.env.secrets)) {
    secrets[name] = ecs.Secret.fromSecretsManager(ref.secret, ref.field);
  }
  const container = task.addContainer(props.process, {
    containerName: props.process,
    image: props.image,
    essential: true,
    readonlyRootFilesystem: readOnlyPaths !== undefined,
    ...(DROP_ALL_CAPABILITIES.has(props.process)
      ? {
          linuxParameters: new ecs.LinuxParameters(scope, `${id}-Linux`, {
            initProcessEnabled: false,
          }),
        }
      : {}),
    environment: props.env.environment,
    secrets,
    logging: ecs.LogDrivers.awsLogs({
      logGroup: props.logGroup,
      streamPrefix: props.process,
      // Logging never blocks the process; a full buffer drops lines rather than stalling.
      mode: ecs.AwsLogDriverMode.NON_BLOCKING,
      maxBufferSize: Size.mebibytes(25),
    }),
    portMappings: (props.ports ?? []).map((containerPort) => ({ containerPort })),
    stopTimeout: Duration.seconds(30),
    ...(props.command ? { command: [...props.command] } : {}),
    ...(props.workingDirectory ? { workingDirectory: props.workingDirectory } : {}),
    ...(props.entryPoint ? { entryPoint: [...props.entryPoint] } : {}),
    ...(props.healthCheck ? { healthCheck: props.healthCheck } : {}),
  });
  acknowledge(
    task,
    'AwsSolutions-ECS2',
    'Only settings that are not secret are plain environment variables; every secret is injected from Secrets Manager (a test asserts it).',
  );
  acknowledge(
    task.obtainExecutionRole(),
    'AwsSolutions-IAM5[Resource::*]',
    "ecr:GetAuthorizationToken has no resource to scope to; the role pulls only this image and reads only this task's secrets.",
  );
  container.linuxParameters?.dropCapabilities(ecs.Capability.ALL);
  (readOnlyPaths ?? []).forEach((containerPath, index) => {
    const sourceVolume = `writable-${index}`;
    task.addVolume({ name: sourceVolume });
    container.addMountPoints({ containerPath, sourceVolume, readOnly: false });
  });
  return task;
}
