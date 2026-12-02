// CI's `changes` job: does this run need the test jobs, or only the static checks?
//
// It answers "docs only" (code=false) for a push to a pull request when both hold:
//   1. every file the push changed is documentation: under docs/, or a Markdown file anywhere
//      (no test, build or app reads either); and
//   2. the commit before the push passed CI in full (a run of this workflow that succeeded).
// Condition 2 keeps the chain honest: a code push whose run was cancelled by the docs push that
// followed it, or that failed, is never covered by a skipped run. A skipped run succeeds only when
// the run before it did, so every green run stands on a commit whose code was tested.
// Anything else (a pull request opened or reopened, a push to main, a comparison too large to
// list, an API error) answers code=true, and every job runs.
//
// Inputs from the workflow: GITHUB_TOKEN (actions: read, contents: read), GITHUB_REPOSITORY,
// GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_WORKFLOW_REF, GITHUB_OUTPUT.
import { appendFileSync, readFileSync } from 'node:fs';

const DOCS = (file) => file.startsWith('docs/') || file.endsWith('.md');

/** @param {boolean} code @param {string} why */
function answer(code, why) {
  console.log(`code=${code}: ${why}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `code=${code}\n`);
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

async function main() {
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request')
    return answer(true, `a ${process.env.GITHUB_EVENT_NAME} event is always checked in full`);
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  if (event.action !== 'synchronize' || !event.before || !event.after)
    return answer(true, `a pull request ${event.action} event is checked in full`);

  const comparison = await api(`/compare/${event.before}...${event.after}`);
  const files = (comparison.files ?? []).map((file) => file.filename);
  if (comparison.status !== 'ahead' || files.length === 0 || files.length >= 300)
    return answer(
      true,
      `the push is not a plain list of new commits (${comparison.status}, ${files.length} files)`,
    );
  const code = files.filter((file) => !DOCS(file));
  if (code.length > 0)
    return answer(true, `the push changes ${code.length} non-docs files, ${code[0]} first`);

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
    return answer(
      true,
      `the commit before the push (${event.before.slice(0, 7)}) has no green run of ${workflowPath}`,
    );
  return answer(
    false,
    `docs only (${files.length} files), on top of a green run of ${event.before.slice(0, 7)}`,
  );
}

main().catch((error) => answer(true, `could not decide (${error.message}), so everything runs`));
