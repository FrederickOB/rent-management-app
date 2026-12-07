// CI's Checks job, "What changed": which tests does this run need?
//
// `code` answers "docs only" (code=false) for a push to a pull request when both hold:
//   1. every file the push changed is documentation: under docs/, or a Markdown file anywhere
//      (no test, build or app reads either); and
//   2. the commit before the push passed CI in full (a run of this workflow that succeeded).
// Condition 2 keeps the chain honest: a code push whose run was cancelled by the docs push that
// followed it, or that failed, is never covered by a skipped run. A skipped run succeeds only when
// the run before it did, so every green run stands on a commit whose code was tested.
// With code=false the Tests, End-to-end and Traceability jobs skip.
//
// The area outputs (`images`, `restore`, `infra`, `lighthouse`; founder, 2026-12-07: only the
// checks a change needs) say whether a pull request touches what each conditional check covers:
// the image scan, the backup and restore check, the infrastructure tests and the Lighthouse
// budgets, steps of the Tests and End-to-end jobs. They look at the pull request's whole diff
// against its base, not only the latest push, so a check whose run was cancelled by a later push
// still runs on the next one. Every area also counts as touched when CI
// itself, the lockfile or the Node version changes.
//
// Anything else (a push to main, a comparison too large to list, an API error) answers true for
// every output, and every check runs. Deploys follow only main, which always runs everything.
//
// Inputs from the workflow: GITHUB_TOKEN (actions: read, contents: read), GITHUB_REPOSITORY,
// GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_WORKFLOW_REF, GITHUB_OUTPUT.
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DOCS = (file) => file.startsWith('docs/') || file.endsWith('.md');

/** A change to any of these could change what every job sees. Paths are from the repository root. */
const EVERYWHERE = [
  '.github/workflows/ci.yml',
  '.github/actions/',
  'scripts/ci-changes.mjs',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.nvmrc',
];

/**
 * Paths each area job checks, from the repository root. A path ending in `/` covers everything
 * under it; one starting with `**\/` covers a file of that name in any folder.
 */
export const AREAS = {
  // Images: the four Fargate images built for linux/arm64 and scanned. The end-to-end job builds
  // the same Dockerfiles on every run, so a broken build still fails there.
  images: ['**/Dockerfile', '.dockerignore', '.trivyignore.yaml', 'scripts/scan-images.sh'],
  // Backup and restore: dump the seeded database, restore it and verify every audit chain. The
  // chains, triggers and grants live in the migrations; the end-to-end job seeds on every run.
  restore: [
    'packages/db/',
    'docker/postgres/',
    'scripts/db-backup.sh',
    'scripts/db-restore.sh',
    'scripts/backup-crypt.mjs',
    'scripts/ci-restore-check.sh',
    'docker-compose.yml',
  ],
  // Infrastructure: the CDK app and the region latency test page.
  infra: ['infra/', 'tools/latency-test/', 'packages/config/'],
  // Lighthouse budgets: the links pages and the tenant web app, on the 3G profile.
  lighthouse: [
    'apps/links/',
    'apps/tenant/',
    'packages/tokens/',
    'packages/contracts/',
    'packages/documents/',
    'scripts/e2e-images.sh',
    'scripts/e2e-images/',
    'docker-compose.images.yml',
  ],
};

const matches = (file, path) => {
  if (path.endsWith('/')) return file.startsWith(path);
  if (path.startsWith('**/')) return file === path.slice(3) || file.endsWith(path.slice(2));
  return file === path;
};

/** Which areas a list of changed files touches. */
export function touchedAreas(files) {
  const everywhere = files.some((file) => EVERYWHERE.some((path) => matches(file, path)));
  return Object.fromEntries(
    Object.entries(AREAS).map(([area, paths]) => [
      area,
      everywhere || files.some((file) => paths.some((path) => matches(file, path))),
    ]),
  );
}

const ALL_AREAS = Object.fromEntries(Object.keys(AREAS).map((area) => [area, true]));

/** @param {Record<string, boolean>} outputs @param {string} why */
function answer(outputs, why) {
  const lines = Object.entries(outputs).map(([key, value]) => `${key}=${value}`);
  console.log(`${lines.join(' ')}: ${why}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
}

async function api(path) {
  const response = await fetch(
    `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${path}`,
    {
      headers: {
        authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
      },
    },
  );
  if (!response.ok) throw new Error(`GET ${path}: ${response.status}`);
  return response.json();
}

/**
 * The files a three-dot comparison lists (what `to` changed since its merge base with `from`),
 * or null when it cannot be trusted to list them all. A push must be `ahead` of the commit before
 * it (a force-push is checked in full). A pull request's branch may also be `diverged` from its
 * base, which simply moved on; the merge base keeps the list to the pull request's own changes.
 */
async function changedFiles(from, to, { diverged = false } = {}) {
  const comparison = await api(`/compare/${from}...${to}`);
  const files = (comparison.files ?? []).map((file) => file.filename);
  const usable = comparison.status === 'ahead' || (diverged && comparison.status === 'diverged');
  if (!usable || files.length === 0 || files.length >= 300) return null;
  return files;
}

/** Whether the push leaves the code as a green run tested it, and why. */
async function codeChanged(event) {
  if (event.action !== 'synchronize' || !event.before || !event.after)
    return [true, `a pull request ${event.action} event is checked in full`];
  const files = await changedFiles(event.before, event.after);
  if (!files) return [true, 'the push is not a plain list of new commits'];
  const code = files.filter((file) => !DOCS(file));
  if (code.length > 0)
    return [true, `the push changes ${code.length} non-docs files, ${code[0]} first`];

  // This workflow's file, so a run of another workflow on the same commit never counts.
  const workflowPath = (process.env.GITHUB_WORKFLOW_REF ?? '')
    .split('@')[0]
    .split('/')
    .slice(2)
    .join('/');
  const runs = await api(`/actions/runs?head_sha=${event.before}&event=pull_request&per_page=50`);
  const passed = (runs.workflow_runs ?? []).some(
    (run) =>
      run.path === workflowPath && run.status === 'completed' && run.conclusion === 'success',
  );
  if (!passed)
    return [
      true,
      `the commit before the push (${event.before.slice(0, 7)}) has no green run of ${workflowPath}`,
    ];
  return [
    false,
    `docs only (${files.length} files), on top of a green run of ${event.before.slice(0, 7)}`,
  ];
}

async function main() {
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request')
    return answer(
      { code: true, ...ALL_AREAS },
      `a ${process.env.GITHUB_EVENT_NAME} event is always checked in full`,
    );
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));

  const [code, why] = await codeChanged(event);
  const { base, head } = event.pull_request ?? {};
  const files =
    base?.sha && head?.sha ? await changedFiles(base.sha, head.sha, { diverged: true }) : null;
  if (!files)
    return answer(
      { code, ...ALL_AREAS },
      `${why}; the pull request's diff could not be listed, so every area runs`,
    );
  const areas = touchedAreas(files);
  const touched = Object.keys(areas).filter((area) => areas[area]);
  return answer(
    { code, ...areas },
    `${why}; the pull request's ${files.length} files touch ${touched.join(', ') || 'no area job'}`,
  );
}

// Run only as a script, so the test can import touchedAreas.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) =>
    answer({ code: true, ...ALL_AREAS }, `could not decide (${error.message}), so everything runs`),
  );
