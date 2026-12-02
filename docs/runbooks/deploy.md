# Deploying, and rolling back

- **Status:** M12a. The pipeline (`.github/workflows/deploy.yml`) and its helper scripts (`infra/deploy/`) are written and checked offline. They first run in M12b, once the AWS accounts exist (`docs/runbooks/aws-setup.md`) and the repository variable `AWS_DEPLOY_ENABLED` is `true`. Until then the workflow does nothing.
- **Covers:** releasing a new version to staging and production, database migrations, infrastructure changes, and going back to the previous version (M12 decisions 9 and 10, plan section 4.7, ADR-015).
- **Rule that never bends:** nobody changes AWS by hand. Every change goes through a pull request and the pipeline. The only exceptions are the one-time steps in `aws-setup.md` and the break-glass procedure (`break-glass.md`).

## What a release is

A release is one commit on `main`, identified by its commit hash.
- **Images:** the four images (api, worker, web, links) are built once, for arm64, from that commit. They are scanned, then pushed to each environment's ECR with the commit hash as the tag. Tags can't be overwritten.
- **Tenant site:** the tenant web build is exported per environment (its API address is fixed at build time) and uploaded to that environment's bucket.

## The normal path

1. **A pull request merges to `main` after CI passes.** A PR that changes `infra/` shows `cdk diff` for both environments as a comment; read it before approving.
2. **Staging deploys by itself:**
    - first, any infrastructure changes (`cdk deploy`);
    - then the **migration task** runs to completion with the new api image and only the `rent_owner` secret. On a new environment's first release, the **database bootstrap** task runs before it once (the roles and the database);
    - only if both exit 0 do the services roll: new tasks start, pass their health checks, then old ones stop. ECS's circuit breaker stops a release whose tasks keep failing and goes back to the previous one;
    - the tenant site is uploaded, and CloudFront's cache for it is cleared;
    - **smoke checks:** every health route (`/health/ready`, `/health/worker`, web and links `/health`), a links page and the tenant site.
3. **Production waits for approval** in the GitHub `production` environment (you are the required reviewer). Approve only after staging's smoke checks pass, and after the nightly staging e2e run if the release is large. Production then runs the same steps with the same images.
4. **Watch for 15 minutes:** the CloudWatch dashboard (5xx, p95 latency, queue age), and any page from SNS.

## Migrations: expand, then contract

A rolling deploy runs old and new tasks side by side for a few minutes, both on the new schema. So:
- **Add before you use.** New columns, tables and functions arrive in one release, and the code that needs them in that release or a later one.
- **Remove after nobody uses.** A column or function is dropped only in a release after the one whose code stopped using it.
- **Never rename in place.** Add the new one, copy, switch the code, then drop the old one in a later release.
- **Money tables are append-only** (CLAUDE.md section 4): a migration never updates or deletes journal rows, payments, allocations or receipts.
- **Migrations only go forward.** There are no down-migrations. Going back means redeploying the old images on the new schema, which expand-then-contract keeps safe.

## Rolling back

**When:** errors or a broken flow that started with a release, and that a quick fix can't solve within about 30 minutes.

1. In GitHub Actions, run **Deploy** by hand (`workflow_dispatch`): choose the environment, and give the **previous release's commit hash** as `image_tag`. Find it in an earlier successful deploy run's summary. The SSM parameter that records the released tag holds the *current* release, which is the one you're rolling back, so it isn't the place to look.
2. The pipeline builds nothing and pushes nothing. It skips the migrations: the old images run on the newer schema, which expand-then-contract keeps safe. It points the task definitions at the old images, rolls the services, runs the smoke checks and records the old tag as released.
3. **The tenant site and infrastructure are not rolled back by this path.**
    - **Tenant site:** it stays on the newer build. If that is the problem, revert the commit on `main` and let the pipeline deploy forward.
    - **Infrastructure:** if the bad release changed it, revert that PR and merge the revert; `cdk deploy` then puts it back.
4. **Data written by the bad release stays.** If it wrote wrong money records, correct them as the ledger requires: reversals and correcting entries, never edits (CLAUDE.md section 4). Follow `incident-response.md`.
5. Write down what happened, what was rolled back and when, in the incident record.

**Drill it once in staging during M12b:** deploy a release, roll back to the one before, check the smoke checks pass, then roll forward again. Record how long it took.

## One-off commands on AWS

The incident and setup commands, which run with `pnpm …` locally, run on AWS as one-off tasks from the **api** image:
- `identity:recover`, `ops:replay-webhooks`, `ops:redrive`, `ops:reconcile`;
- `identity-reencrypt`, `platform:bootstrap`.

The task gets the database and the other secrets as the API does; nobody types a password.
1. Sign in as `Admin` (an emergency or a setup step, `break-glass.md`) and record why.
2. **Find the values:**
    - `td` and `sg`: the outputs `ApiTaskDefinition` and `ApiSecurityGroup` of `Rent-<Env>-App`;
    - `subnets`: the output `TaskSubnets` of `Rent-<Env>-Cluster`.
3. **Run:**

   ```bash
   aws ecs run-task --cluster rent-$E --task-definition "$td" --launch-type FARGATE \
     --network-configuration "awsvpcConfiguration={subnets=[$subnets],securityGroups=[$sg],assignPublicIp=DISABLED}" \
     --overrides '{"containerOverrides":[{"name":"api","command":["node_modules/.bin/tsx","--tsconfig","../../packages/server/tsconfig.runtime.json","../../packages/server/scripts/<script>.ts","--allow-rent-database", "…"]}]}' \
     --profile $P --region $R
   ```

    - `--allow-rent-database` is needed by the identity and ops commands, because the database is named `rent` on AWS. `platform:bootstrap` doesn't take it.
    - The command's other arguments are those the local runbook gives (`failed-webhooks.md`, `lost-authenticator.md`, `payments-reconciliation.md`), always including `--operator` and `--reason`.
    - Use `--dry-run` first where the command has it.
4. **Read the output** in the log group `/rent/$E/api`. Each command records its run in the audit chain.

## Restarting the services

Use this after a secret changes (`secrets-and-keys.md`): a task reads its secrets only when it starts.
1. In GitHub, open **Actions → Deploy → Run workflow** on `main`.
2. Set `environment`, and `restart` to `api,worker`, `web,links` or `all`. Leave `image_tag` empty; if both are set, the restart wins and nothing is built or rolled back.
3. Production waits for your approval, as for any deploy.

It forces a rolling restart of each chosen service on its current task definition, waits until the service is stable (up to 30 minutes), then runs the smoke checks. It builds, pushes and migrates nothing, and changes no stack. ECS's circuit breaker still stops a restart whose tasks fail.

From the command line: `gh workflow run deploy.yml -f environment=production -f restart=api,worker`.

## Infrastructure changes

- Changes to `infra/` are code like any other: a PR with tests (`pnpm --filter @rent/infra test`, which runs cdk-nag too) and the `cdk diff` comment.
- **Read the diff for replacements.** "Replace" on a database, bucket, KMS key or Secrets Manager secret means data loss or downtime. Production's database and evidence bucket are protected from deletion, but stop and ask before approving any replacement.
- **Values for M12b** (account ids, domain, region, on-call list) are in `infra/config/`. `pnpm --filter @rent/infra placeholders` lists what's still a placeholder, and the pipeline refuses to deploy while any remain.

## A new environment's first release

`aws-setup.md` covers creating the accounts and bootstrapping CDK. Then the first pipeline run:
1. creates the stacks in order: Dns, Backup, Pipeline, Data, Recovery, Edge, Cluster, App;
2. runs the database bootstrap (roles: `rent_owner`, `rent_app` with its two logins for rotation, `rent_system`), then the migrations;
3. starts the services.

**Then, in production only:**
- run `platform:bootstrap` as a one-off task (below), with the command `cd /app/packages/server && /app/apps/api/node_modules/.bin/tsx --tsconfig tsconfig.runtime.json scripts/platform-bootstrap.ts` and the arguments the script asks for (it takes no `--allow-rent-database`). It creates the platform company, its book and the first platform admin's invitation;
- add a **second platform admin** as soon as you can. With one, an emergency platform-wide sign-out waits out a 24-hour cooling-off (OQ-29; `secrets-and-keys.md`).

Production is never seeded. Staging gets the Accra demo dataset (`pnpm db:seed --confirm-database=<name>` with `DEPLOYMENT=staging`; CLAUDE.md section 13). The seed refuses production whatever is set.

## What production must never have

The production stack's tests assert each of these, and the apps refuse to start with them:
- **No fake providers,** no demo data, and no `E2E_TEST_CONTROLS` or `E2E_DATABASE_OWNER_URL`.
- **No `AUTH_RATE_LIMITS=off`.**
- **`LIVE_RENT_COLLECTION` is disabled** until counsel's licensing opinion (OQ-03), and the person who enables it is named in configuration.
- **`DEPLOYMENT=production`.**
