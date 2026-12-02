import { Duration } from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import type { EnvironmentConfig } from '../config';
import { metricNamespace, LOG_METRICS } from './app-contract';
import { clusterName, databaseInstanceId } from './names';

/** The names of the EventBridge rules that record deployments (App stack). */
export const deployRuleName = (
  config: EnvironmentConfig,
  outcome: 'completed' | 'failed',
): string => `rent-${config.name}-deploy-${outcome}`;

/** Metric names the App stack's metric filters publish. */
export const QUEUE_METRICS = {
  all: 'QueueMaxAgeSeconds',
  payments: 'PaymentsQueueMaxAgeSeconds',
  criticalAlerts: 'CriticalOpsAlerts',
} as const;

interface DashboardInputs {
  readonly uptime: readonly { readonly label: string; readonly metric: cloudwatch.Metric }[];
  readonly distributions: readonly {
    readonly label: string;
    readonly id: string;
    /** Served by the load balancer (origin latency is measured), not from S3. */
    readonly dynamic: boolean;
  }[];
}

/**
 * The dashboard (M12 plan 4.8): availability over 30 days, p95 latency, 5xx, queue age, database
 * health and deployments. It lives with the uptime checks in us-east-1 and reads the primary
 * region's metrics by name (the database, the cluster and our own namespace are named
 * deterministically), so no stack needs another region's identifiers.
 */
export function dashboardWidgets(
  config: EnvironmentConfig,
  inputs: DashboardInputs,
): cloudwatch.IWidget[][] {
  const region = config.region;
  const cloudFront = (id: string, metricName: string, statistic: string, label: string) =>
    new cloudwatch.Metric({
      namespace: 'AWS/CloudFront',
      metricName,
      dimensionsMap: { DistributionId: id, Region: 'Global' },
      statistic,
      period: Duration.minutes(5),
      region: 'us-east-1',
      label,
    });
  const database = (metricName: string, statistic = 'Average') =>
    new cloudwatch.Metric({
      namespace: 'AWS/RDS',
      metricName,
      dimensionsMap: { DBInstanceIdentifier: databaseInstanceId(config) },
      statistic,
      period: Duration.minutes(5),
      region,
    });
  const own = (metricName: string, statistic = 'Maximum') =>
    new cloudwatch.Metric({
      namespace: metricNamespace(config),
      metricName,
      statistic,
      period: Duration.minutes(1),
      region,
    });
  const deploys = (outcome: 'completed' | 'failed') =>
    new cloudwatch.Metric({
      namespace: 'AWS/Events',
      metricName: 'TriggeredRules',
      dimensionsMap: { RuleName: deployRuleName(config, outcome) },
      statistic: 'Sum',
      period: Duration.hours(1),
      region,
      label: `deployments ${outcome}`,
    });
  const dynamicSites = inputs.distributions.filter((d) => d.dynamic);

  return [
    [
      new cloudwatch.TextWidget({
        markdown: `# Rent ${config.name}\nAvailability target 99.5% a month (NFR-AVAIL). Uptime checks every 30 s; alarms page the on-call list.`,
        width: 24,
        height: 2,
      }),
    ],
    [
      new cloudwatch.SingleValueWidget({
        title: 'Availability, last 30 days (% of uptime checks passing)',
        metrics: inputs.uptime.map(
          ({ label, metric }, index) =>
            new cloudwatch.MathExpression({
              expression: `100 * up${index}`,
              usingMetrics: { [`up${index}`]: metric },
              label,
              period: Duration.days(30),
            }),
        ),
        start: '-P30D',
        setPeriodToTimeRange: true,
        width: 24,
        height: 4,
      }),
    ],
    [
      new cloudwatch.GraphWidget({
        title: 'p95 latency at the origin (ms)',
        left: dynamicSites.map((d) => cloudFront(d.id, 'OriginLatency', 'p95', d.label)),
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: '5xx responses (%)',
        left: inputs.distributions.map((d) => cloudFront(d.id, '5xxErrorRate', 'Average', d.label)),
        width: 12,
      }),
    ],
    [
      new cloudwatch.GraphWidget({
        title: 'Oldest waiting job (seconds)',
        left: [
          own(QUEUE_METRICS.all).with({ label: 'all queues' }),
          own(QUEUE_METRICS.payments).with({ label: 'payments queues' }),
        ],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: `Critical ops alerts (${LOG_METRICS.opsAlert.message})`,
        left: [own(QUEUE_METRICS.criticalAlerts, 'Sum').with({ period: Duration.minutes(5) })],
        width: 12,
      }),
    ],
    [
      new cloudwatch.GraphWidget({
        title: 'Database CPU (%) and connections',
        left: [database('CPUUtilization')],
        right: [database('DatabaseConnections', 'Maximum')],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: 'Database free storage and memory (bytes)',
        left: [database('FreeStorageSpace', 'Minimum'), database('FreeableMemory', 'Minimum')],
        width: 12,
      }),
    ],
    [
      new cloudwatch.GraphWidget({
        title: 'Service CPU (%)',
        left: ['api', 'worker', 'web', 'links'].map(
          (service) =>
            new cloudwatch.Metric({
              namespace: 'AWS/ECS',
              metricName: 'CPUUtilization',
              dimensionsMap: { ClusterName: clusterName(config), ServiceName: service },
              statistic: 'Average',
              period: Duration.minutes(5),
              region,
              label: service,
            }),
        ),
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: 'Deployments',
        left: [deploys('completed'), deploys('failed')],
        width: 12,
      }),
    ],
  ];
}
