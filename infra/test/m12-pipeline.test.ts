import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { production } from '../config/production';
import { staging } from '../config/staging';
import { only, resourcesOf, synth } from './synth';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const workflow = read('../../.github/workflows/deploy.yml');
const setupAction = read('../../.github/actions/setup/action.yml');

/** Each job of deploy.yml as its text, by name (two-space keys under `jobs:`). */
function jobs(): Map<string, string> {
  const body = workflow.slice(workflow.indexOf('\njobs:\n') + '\njobs:\n'.length);
  const starts = [...body.matchAll(/^ {2}([a-z-]+):$/gm)];
  return new Map(
    starts.map((match, i) => [
      match[1]!,
      body.slice(match.index, i + 1 < starts.length ? starts[i + 1]!.index : undefined),
    ]),
  );
}

describe("M12 review M1: only a push to this repository's main can release", () => {
  const byName = jobs();

  it('a CI run from a fork, or from anything but a push to main, never starts a build', () => {
    const build = byName.get('build')!;
    for (const condition of [
      "github.event.workflow_run.event == 'push'",
      'github.event.workflow_run.head_repository.full_name == github.repository',
      "github.event.workflow_run.head_branch == 'main'",
      "github.event.workflow_run.conclusion == 'success'",
    ]) {
      expect(build).toContain(condition);
    }
  });

  it('every job that assumes an AWS role first checks its commit is on origin/main, or runs on main itself', () => {
    for (const [name, job] of byName) {
      if (!job.includes('configure-aws-credentials')) continue;
      const credentials = job.indexOf('configure-aws-credentials');
      if (name === 'diff') {
        // Pull requests from this repository only; the diff role reads templates and nothing else.
        expect(job).toContain('github.event.pull_request.head.repo.full_name == github.repository');
        continue;
      }
      if (name === 'restart') {
        expect(job).toContain("github.ref == 'refs/heads/main'");
        continue;
      }
      const check = job.indexOf('git merge-base --is-ancestor "$RELEASE_SHA" origin/main');
      expect(check, name).toBeGreaterThan(0);
      expect(check, name).toBeLessThan(credentials);
      // Dispatches run only from main.
      expect(job, name).toContain("github.ref == 'refs/heads/main'");
    }
  });

  it('the deploy role still trusts only main in its own GitHub environment', () => {
    for (const config of [production, staging]) {
      const [, role] = only(
        resourcesOf(synth(config).templates.pipeline, 'AWS::IAM::Role').filter(
          ([, r]) => r.Properties?.RoleName === `rent-${config.name}-deploy`,
        ),
      );
      expect(JSON.stringify(role)).toContain(
        `"token.actions.githubusercontent.com:sub":"repo:FrederickOB/rent-management-app:environment:${config.name}:ref:refs/heads/main"`,
      );
    }
  });
});

describe('M12 review S2: every action is pinned by commit where credentials exist', () => {
  it.each([
    ['deploy.yml', workflow],
    ['.github/actions/setup', setupAction],
  ])('%s', (_name, text) => {
    const uses = [...text.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]!);
    expect(uses.length).toBeGreaterThan(0);
    for (const action of uses) {
      if (action.startsWith('./')) continue;
      expect(action).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
    }
  });
});

describe('M12 review S3, S5, S6: the build holds no credentials; releases, rollbacks and restarts never cancel each other', () => {
  const byName = jobs();

  it('the build job assumes no role, and builds both tenant web apps', () => {
    const build = byName.get('build')!;
    expect(build).not.toContain('configure-aws-credentials');
    expect(build).not.toContain('id-token: write');
    expect(build).toContain('pnpm --filter @rent/tenant build');
    for (const name of ['staging', 'production', 'restart']) {
      expect(byName.get(name)!, name).not.toContain('@rent/tenant build');
      expect(byName.get(name)!, name).toContain(
        "pnpm install --frozen-lockfile --filter '@rent/infra...'",
      );
    }
  });

  it('artifacts last long enough for a late production approval, and production checks the digests', () => {
    for (const match of workflow.matchAll(/retention-days: (\d+)/g)) {
      expect(Number(match[1])).toBeGreaterThanOrEqual(30);
    }
    expect(byName.get('production')!).toContain(
      'diff -u "$RUNNER_TEMP/digests/staging.txt" "$RUNNER_TEMP/digests/production.txt"',
    );
  });

  it('each environment has its own groups for releases, rollbacks and restarts, none cancelled', () => {
    expect(byName.get('staging')!).toContain(
      "group: staging-${{ inputs.image_tag != '' && 'rollback' || 'release' }}",
    );
    expect(byName.get('production')!).toContain(
      "group: production-${{ inputs.image_tag != '' && 'rollback' || 'release' }}",
    );
    expect(byName.get('restart')!).toContain('group: ${{ inputs.environment }}-restart');
    for (const name of ['staging', 'production', 'restart']) {
      expect(byName.get(name)!, name).toContain('cancel-in-progress: false');
    }
  });

  it('review S8: a restart succeeds only when each new deployment completed', () => {
    const script = read('../deploy/restart.sh');
    expect(script).toContain('rolloutState');
    expect(script).toContain('COMPLETED');
  });

  it('a migration that outlives its wait is stopped', () => {
    expect(read('../deploy/migrate.sh')).toContain('aws ecs stop-task');
  });
});

describe('M12 review S1: the pull-request diff role reads templates, nothing else', () => {
  it.each([production, staging])('$name: it can assume no role', (config) => {
    const { templates } = synth(config);
    const [, policy] = only(
      resourcesOf(templates.pipeline, 'AWS::IAM::Policy').filter(([id]) =>
        id.startsWith('DiffRole'),
      ),
    );
    const text = JSON.stringify(policy);
    expect(text).not.toContain('sts:AssumeRole');
    expect(text).not.toContain('lookup-role');
  });
});
