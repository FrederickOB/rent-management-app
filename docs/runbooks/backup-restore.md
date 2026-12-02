# Backup and restore

- **Status:** M11. The local scripts, the CI restore check and the two drills (a restore, and point-in-time recovery from a base backup and the WAL archive) work and were run on 2026-11-10; CI runs both drills monthly (`.github/workflows/scheduled.yml`). The production settings are written as code in M12a (`infra/`, the Data stack) and applied in M12b; staging keeps 7 days. The recovery targets were set by the founder on 2026-11-10 (M11 decision 10).
- **Covers:** the PostgreSQL database: the ledger, the audit chains and every business record (NFR backup; `docs/plans/M1.md` section 4.19).

## Production settings (infrastructure step)

Apply these when the RDS instance is created, in the region chosen under ADR-009. Values marked *proposed* are starting points chosen for this runbook, not requirements; confirm them at that step.

| Setting | Value |
| --- | --- |
| Encryption at rest | On, with a customer-managed KMS key. RDS cannot encrypt an existing instance, so create it encrypted. Backups and snapshots inherit the key. |
| Automated backups | On, kept 30 days: point-in-time recovery to any moment in the last 30 days. |
| Backup window | 02:00 to 03:00 Africa/Accra (UTC), after the nightly audit jobs at 01:00 and 01:30 (*proposed*). |
| Daily snapshots | Not built in M12 (*proposed*, for later). The automated backups above already give 30 days of point-in-time recovery in both regions. An AWS Backup plan would add daily snapshots kept longer, and Vault Lock. |
| Cross-region copies | RDS replicates its automated backups to the second region (ADR-009), encrypted with a KMS key there, so point-in-time recovery works there too (built in M12a). The field-encryption key has a replica there, so a restored copy can still decrypt ID and account numbers. |
| Deletion protection | On, with a final snapshot if the instance is ever deleted. |
| Restore drill | Quarterly in production, as below (the NFR); monthly in CI with plain PostgreSQL tools. |
| Recovery point objective (RPO) | At most 5 minutes of data lost (founder, M11 decision 10). RDS point-in-time recovery meets it. |
| Recovery time objective (RTO) | Service back within 4 hours of the decision to restore (founder, M11 decision 10). |

Decide at the same step:

- **Vault Lock.** AWS Backup Vault Lock stops anyone, administrators included, from deleting backups early. Its compliance mode cannot be undone, so choose the mode deliberately.
- **Where copies may live.** Copying personal data to another region, and keeping it in backups after an Act 843 deletion request, are questions for counsel (OQ-14, OQ-49; the `data_retention.*` rules are unverified).
- **Evidence files.** Signed documents and audit anchors live in S3 with versioning and Object Lock (ADR-006). Both buckets replicate to the same second region (built in M12a): the database refers to object versions by id and SHA-256.

## Restoring from AWS backups, and the quarterly drill

A real restore and the drill follow the same steps, except that a drill's copy is deleted afterwards instead of put into service. **First run: M12b.** The commands are confirmed and timed then, and this section updated.

**A dump or snapshot from before migration 0085** (ADR-016) must be migrated before use, because its system functions don't work on a database whose system role lacks `BYPASSRLS`, as on RDS. Restoring production's own backups is unaffected.

**Names you need,** from the stacks' outputs (`aws cloudformation describe-stacks --stack-name <stack>`):
- **`Rent-<Env>-Data`:** `DatabaseInstanceId` (`rent-<env>`), `DatabaseSubnetGroup`, `DatabaseSecurityGroup`, `DatabaseParameterGroup` and `DatabaseKey`.
- **`Rent-<Env>-Cluster`:** `BootstrapTaskDefinition`, `TaskSubnets` and `TaskSecurityGroup`.
- **`Rent-<Env>-App`:** `ApiTaskDefinition` and `ApiSecurityGroup`.

In the commands, `E` is the environment, `P=rent-$E-admin`, and `R` is the primary region.

1. **Open an incident or drill record.** Sign in as `Admin` (`break-glass.md`).
2. **Restore to a new instance named `rent-restore-<yyyymmdd>`. Never restore over production.** The check script accepts the database name `rent` only on an instance with that name.

   ```bash
   aws rds restore-db-instance-to-point-in-time --source-db-instance-identifier rent-$E \
     --target-db-instance-identifier rent-restore-<yyyymmdd> \
     --restore-time <UTC time>   # or --use-latest-restorable-time
   ```

   Add the options below, each with its output's value, then wait with `aws rds wait db-instance-available --db-instance-identifier rent-restore-<yyyymmdd>`.
   - `--db-subnet-group-name <DatabaseSubnetGroup>`, `--vpc-security-group-ids <DatabaseSecurityGroup>`, `--db-parameter-group-name <DatabaseParameterGroup>`
   - `--no-publicly-accessible`, `--storage-type gp3`, `--ca-certificate-identifier rds-ca-rsa2048-g1`
   - For a **real restore**, also make it like production: `--multi-az --deletion-protection --copy-tags-to-snapshot --backup-retention-period 30`, plus `--enable-cloudwatch-logs-exports postgresql upgrade --enable-performance-insights --performance-insights-kms-key-id <DatabaseKey>`.
   - A **drill** can stay single-AZ.
3. **Set the copy's master password to the current master secret.** A point-in-time copy keeps every password as it was at the restore point, and the logins rotate, so the current secrets may not match. Read the secret into a shell variable, never on screen:

   ```bash
   pw="$(aws secretsmanager get-secret-value --secret-id /$E/rent/database/master --query SecretString --output text --profile $P --region $R | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).password))')"
   aws rds modify-db-instance --db-instance-identifier rent-restore-<yyyymmdd> --master-user-password "$pw" --apply-immediately --profile $P --region $R
   unset pw
   ```

   CloudTrail records the call with the password hidden.
4. **Reset the two logins on the copy:** run the database bootstrap against it as a one-off task.
    - Use `BootstrapTaskDefinition`, with the environment override `DATABASE_HOST=<the copy's endpoint>`, and `TaskSubnets` and `TaskSecurityGroup`.
    - It signs in as the master user, sets `rent_owner`'s and the app login's passwords to their current secrets, and repeats the grants. It changes no data.
5. **Run every nightly check against the copy** as a one-off task, with `ApiTaskDefinition` and `ApiSecurityGroup` (`deploy.md`, "One-off commands on AWS"). Override:
    - the command (it runs in `/app/apps/api`): `node_modules/.bin/tsx --tsconfig ../../packages/server/tsconfig.runtime.json ../../packages/server/scripts/drill-checks.ts --rds-restore-copy`;
    - the environment: `DATABASE_HOST` set to the copy's endpoint. Keep `DATABASE_SSLMODE=verify-full`.

    **How it runs:** as the application role, company by company under RLS. It reads only, sends no alerts and prints ids and counts, never personal data. Its output goes to CloudWatch Logs.

    **Exit codes:** 0 when every check passes, 1 when one fails, 2 when it refuses to run (the database or host isn't an RDS restore copy).

    **It covers:**
    - `audit.verify-chain`: every chain recomputed, every recorded anchor still matching;
    - `billing.subledger-check`: books balance; receivables, prepayments and deposits against their sub-ledgers;
    - `ledger.agent-cash-check`, `reporting.fee-check` and `subscription.subledger-check`.
6. **Check the anchors.** For each company, the event at the last anchored sequence number before the restore point must carry the anchored hash (`audit.anchor-heads` job). A mismatch means the chain was rewritten.
7. **For a drill:** record the times (below), then delete the copy, with no final snapshot. `break-glass.md` allows deleting a `rent-restore-…` copy, and only that.
8. **For a real restore, put the copy into service by renaming instances.** Nothing in configuration changes: the database host every task uses names the instance `rent-$E`.
    1. Stop writes: set the `api` and `worker` services' desired count to 0 (`aws ecs update-service --cluster rent-$E --service api --desired-count 0`, and the same for `worker`).
    2. Rename production: `aws rds modify-db-instance --db-instance-identifier rent-$E --new-db-instance-identifier rent-$E-old --apply-immediately`, and wait until it's available.
    3. Rename the copy: the same command from `rent-restore-<yyyymmdd>` to `rent-$E`, and wait. The usual endpoint now reaches the copy.
    4. Set the desired counts back (production: api 2, worker 1), then run **Deploy** with `restart=all` so every task reconnects, and check the smoke checks pass.
    5. Turn on backup replication for the new instance: `aws rds start-db-instance-automated-backups-replication --source-db-instance-arn <its ARN> --kms-key-id <the backup region's replica key> --backup-retention-period 30 --region <backup region>`.
    6. Keep `rent-$E-old` until the incident is closed. Then turn off its deletion protection and delete it with a final snapshot.
9. **Record:**
    - how long the restore took, from the decision to a passing check (and, for a real restore, to service back), against the 4-hour RTO;
    - how much data the restore point lost, against the 5-minute RPO.

**Timing:** a restore takes about 15 to 60 minutes, and the renames about 10.

## The drills (M11)

Both use plain PostgreSQL tools on the Compose image, refuse `rent` (as source and as target), and clean up after themselves. Each runs the same nightly checks the worker runs, through `packages/server/scripts/drill-checks.ts`, and fails if any check fails. The source is a seeded copy, never `rent`: locally a scratch database, in CI `rent_drill_source`.

### Restore: `pnpm drill:restore <source> [--json FILE]`

As run (`scripts/drill-restore.sh`):

1. `pg_dump` of the source as the superuser (forced RLS hides other companies from anyone else), checked with `pg_restore --list`.
2. Restore into a fresh database (`drill_restore_<pid>`) in one transaction, through `scripts/db-restore.sh`.
3. Row counts of every table (182) on both sides, as the superuser: they must be identical.
4. Every nightly check on the copy, as the application role, with row level security on.
5. The copy and the dump are dropped, pass or fail.

Run on 2026-11-10, local (Apple silicon, Docker Desktop), source `rent_scratch_drill` (the demo seed):

| Step | Time |
| --- | ---: |
| Dump (2.2 MB) | 0.9 s |
| Restore | 2.9 s |
| Row counts (182 tables, 6,044 rows, identical) | 0.6 s |
| Nightly checks (17 of 17 passed, 4 companies; 1.2 s of checking, the rest starting the services) | 20.2 s |
| Total | 24.5 s |

Run again the same day after the M11 migration revoked TEMPORARY from `rent_app` (both drills now grant CONNECT only), on `rent_scratch_load`, the load test's database after a smoke run, so with real payment traffic: 192 tables and 46,319 rows identical; the dump (5.8 MB) took 1.6 s and the restore 3.3 s; 9 of 9 checks passed; 25.0 s in total.

The checks were also run on a copy corrupted on purpose: one journal line's amount changed with triggers off. `billing.subledger-check` failed, naming the unbalanced entry, and the drill exited 1.

### Point-in-time recovery: `pnpm drill:pitr <source> [--json FILE]`

As run (`scripts/drill-pitr.sh`), in a throwaway container (`postgres:18.6`, the Compose image; its own port, 54391 or `PITR_PORT`, and its own volume; never the Compose database):

1. Start PostgreSQL with `wal_level=replica`, `archive_mode=on` and an `archive_command` copying each completed segment to an archive directory. Create the roles from `packages/db/sql/bootstrap.sql` (without its `rent` database) and load the source's dump as `rent_drill`.
2. `pg_basebackup --wal-method=stream --checkpoint=fast`.
3. **Changes A:** a company created through `app.create_company` (audited, with its book) and a marker row. Note the time T. **Changes B:** the same again. `pg_switch_wal()`, then wait until the segment holding A, T and B is archived.
4. Stop and remove the server (the primary is lost). Copy the base backup to a new data directory with `restore_command`, `recovery_target_time = T`, `recovery_target_action = 'promote'` and `recovery.signal`, and start a second container on it.
5. Wait until recovery ends (`pg_is_in_recovery()` false). Assert A is present and B absent, then run every nightly check on the recovered `rent_drill`.
6. Both containers and the volume are removed, pass or fail.

Run on 2026-11-10, local, source `rent_scratch_drill`:

| Step | Time |
| --- | ---: |
| Start the server and load the copy | 8.6 s |
| Base backup | 2.8 s |
| Changes A, the target, changes B, WAL archived | 5.2 s |
| Prepare the recovery | 7.1 s |
| Recover to the target (start to promoted) | 5.0 s |
| Nightly checks (21 of 21 passed, 5 companies) | 19.4 s |
| Total | 48.1 s |

Recovered to 09:27:25.10 UTC: company A present and company B absent (4 companies before A, 6 after B, 5 recovered); marker A present, marker B absent.

Run again after TEMPORARY was revoked, on `rent_scratch_load`: 39.3 s in total (base backup 2.8 s, recovery 1.9 s from start to promoted), A present and B absent, 13 of 13 checks passed for 3 companies, as the application role with CONNECT only.

### What the drills say about the targets

- **RPO 5 minutes:** point-in-time recovery returns every change committed up to the chosen moment that reached the WAL archive. RDS archives continuously, uploading WAL every 5 minutes (its "latest restorable time" trails by about that much), so the RPO holds there. The drill archives on demand (`pg_switch_wal`). A self-managed server would need `archive_timeout = 300` or less.
- **RTO 4 hours:** at this size a restore takes seconds. The time that counts is the decision and the work around it: creating the RDS instance from a snapshot or a point in time (typically 15 to 60 minutes for a small instance), running the checks, pointing the apps at it, and checking. Record each part of it in the first production drill (M12).
- **CI:** `.github/workflows/scheduled.yml` runs both drills on the 1st of each month and on demand, on a freshly migrated and seeded `rent_drill_source`, and keeps their JSON results and logs as the `backup-drills` artifact.

## Local commands

They cover the Compose database only. Its data is fake, but treat a dump from any other environment as personal data. `backups/` is ignored by git.

```bash
pnpm db:backup                                            # writes backups/<UTC timestamp>.dump.enc, encrypted
pnpm db:restore backups/20261028T120000Z.dump.enc         # restores into a new database, rent_restore
pnpm db:restore backups/20261028T120000Z.dump.enc my_copy # or into a name you choose
bash scripts/db-backup.sh --plain backups/copy.dump       # unencrypted, only for a copy that never leaves you
```

- The backup is a `pg_dump` custom-format archive, taken as the `postgres` superuser through the Compose container. Company tables force row level security, so only a role that bypasses it sees every company's rows. The script checks that `pg_restore` can read the archive before keeping it. `BACKUP_SOURCE_DB` dumps another database on the Compose server (a scratch copy) instead of `rent`.
- **Encrypted by default (M12).** The checked archive is encrypted with AES-256-GCM by `scripts/backup-crypt.mjs` (Node's own crypto, so no new tool to install), and the plaintext is removed. Dumps and the key are written readable by your user only.
- **The backup key** is 32 random bytes in `~/.config/rent-platform/backup.key`, outside the repository and outside `backups/`. The first backup creates it and says so. `BACKUP_KEY_FILE` names another key file. **Keep a copy of the key where you keep other secrets: without it, no dump it encrypted can be read.** `node scripts/backup-crypt.mjs key-path` prints where it is.
- The restore recognises an encrypted dump by its header. It checks that the key is the one the dump was made with, decrypts into a private temporary file, and checks the authentication tag before it creates the database. A wrong key, or a dump changed by even one byte, stops it with nothing restored. A plain archive (`--plain`, or the drills' own dumps) restores as before.
- The restore refuses `rent` and any database that already exists. It creates the target owned by `rent_owner`, grants `rent_app` CONNECT, and restores in one transaction, so a failure leaves an empty database, never a partial one.
- Roles belong to the server, not the dump. On a fresh server, run `packages/db/sql/bootstrap.sql` first.
- To use a copy, point `DATABASE_URL` at it, for example `postgres://rent_app:rent_app_dev@localhost:54320/rent_restore`. To remove it: `docker compose exec -T postgres dropdb --username=postgres --force rent_restore`.
- The drills (`scripts/drill-restore.sh`, `scripts/drill-pitr.sh`) take their own plain dumps into a temporary folder and delete them when they finish; they are unchanged.

## CI restore check

The `backup` job in `.github/workflows/ci.yml` migrates and seeds a fresh database, then runs `bash scripts/ci-restore-check.sh`. The script dumps `rent` (encrypted, under a key the run creates), restores the dump into a scratch database (`rent_restore_check`) and, as the superuser, calls `audit.verify_chain` for every company that has a company row, a chain head or audit events. It fails unless at least one chain was checked and every chain is intact, and it always drops the scratch database. Locally it runs the same way against the Compose database:

```text
ok      019a3000-0000-7000-8000-000000000001  2 events
ok      019a3000-0000-7000-8000-000000000002  11 events
ok      019a3000-0000-7000-8000-000000000003  3 events
Restore check passed: 3 audit chains (16 events) verified in the restored copy.
```

It shows that a dump and restore keep the evidence intact. It does not test RDS restores or anchors; the quarterly drill covers both.
