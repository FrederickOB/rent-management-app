/**
 * Synthesises an environment's stacks the way `cdk synth` does (same feature flags), offline,
 * and caches them per configuration so each test file builds them once.
 */
import type { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import type { EnvironmentConfig } from '../config';
import { addEnvironment, type EnvironmentStacks, newApp } from '../lib/app';

export const TEST_IMAGE_TAG = 'abc1234';

export interface Synthesised {
  readonly app: App;
  readonly stacks: EnvironmentStacks;
  readonly templates: {
    readonly dns: Template;
    readonly backup: Template;
    readonly pipeline: Template;
    readonly data: Template;
    readonly recovery: Template | null;
    readonly edge: Template;
    readonly cluster: Template;
    readonly app: Template;
  };
}

const cache = new Map<EnvironmentConfig, Synthesised>();

export function synth(config: EnvironmentConfig): Synthesised {
  const cached = cache.get(config);
  if (cached) return cached;
  const app = newApp();
  const stacks = addEnvironment(app, config, TEST_IMAGE_TAG);
  const templates = {
    dns: Template.fromStack(stacks.dns),
    backup: Template.fromStack(stacks.backup),
    pipeline: Template.fromStack(stacks.pipeline),
    data: Template.fromStack(stacks.data),
    recovery: stacks.recovery ? Template.fromStack(stacks.recovery) : null,
    edge: Template.fromStack(stacks.edge),
    cluster: Template.fromStack(stacks.cluster),
    app: Template.fromStack(stacks.app),
  };
  const result = { app, stacks, templates };
  cache.set(config, result);
  return result;
}

export const allTemplates = (s: Synthesised): Template[] =>
  Object.values(s.templates).filter((t): t is Template => t !== null);

type Resource = { Type: string; Properties?: Record<string, unknown>; [key: string]: unknown };

/** Every resource of a type in a template, by logical id. */
export function resourcesOf(template: Template, type: string): [string, Resource][] {
  return Object.entries(template.findResources(type) as Record<string, Resource>);
}

export interface ContainerDefinition {
  Name: string;
  Image: unknown;
  Environment?: { Name: string; Value: unknown }[];
  Secrets?: { Name: string; ValueFrom: unknown }[];
  ReadonlyRootFilesystem?: boolean;
  EntryPoint?: string[];
  Command?: string[];
}

/** Every task definition's family and containers, across the given templates. */
export function taskDefinitions(templates: readonly Template[]): {
  family: string;
  cpu: string;
  containers: ContainerDefinition[];
  props: Record<string, unknown>;
}[] {
  return templates.flatMap((template) =>
    resourcesOf(template, 'AWS::ECS::TaskDefinition').map(([, r]) => {
      const props = r.Properties ?? {};
      return {
        family: String(props.Family),
        cpu: String(props.Cpu),
        containers: props.ContainerDefinitions as ContainerDefinition[],
        props,
      };
    }),
  );
}

/** A container's plain environment as name to value (values may be CloudFormation tokens). */
export function envOf(container: ContainerDefinition): Map<string, unknown> {
  return new Map((container.Environment ?? []).map((e) => [e.Name, e.Value]));
}

export const familyOf = (config: EnvironmentConfig, process: string): string =>
  `rent-${config.name}-${process}`;

/** The one element of a list, failing the test if there is not exactly one. */
export function only<T>(items: readonly T[], what = 'item'): T {
  if (items.length !== 1) throw new Error(`expected exactly one ${what}, found ${items.length}`);
  return items[0] as T;
}
