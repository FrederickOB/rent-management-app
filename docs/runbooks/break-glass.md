# Break-glass access

- **Status:** M12a. The roles and permission sets are defined in `infra/` and `aws-setup.md`; they exist once M12b creates the accounts.
- **Covers:** the rare times a person must act on AWS directly instead of through the pipeline: an emergency the pipeline can't fix, and changing how long evidence is kept once counsel answers (M12 decisions 4 and 8, ADR-015).
- **Rules that never bend:**
    - Normal work never uses these. Every change that can wait goes through a pull request and the pipeline (`deploy.md`).
    - Every use is written down: who, when, why, and what was changed.
    - Nobody deletes evidence, an audit record or a KMS key, and nobody edits a ledger row, breaks glass or not (CLAUDE.md sections 4 and 6).

## The three kinds of elevated access

| Access | What it allows | Session | Assigned |
| --- | --- | --- | --- |
| `Admin` permission set (IAM Identity Center) | Everything in the account (AWS-managed AdministratorAccess) | 1 hour, with MFA | the founder, standing |
| `BreakGlass` permission set, then the `rent-break-glass` role | Only reading evidence objects and changing their Object Lock retention, past governance mode. No delete. | 1 hour, with MFA | nobody, until it's needed; removed afterwards |
| The database master login | Owner of everything in the database | through a one-off task only | no person directly |

There is **no interactive database access**. ECS Exec is off and there is no bastion host. Database work happens through code: a migration, a reversal through the application, or a read-only script run as a one-off task (as the restore checks do, `backup-restore.md`). This keeps the append-only and audit rules true even in an emergency.

## In an emergency (Admin)

Use it when production is down or losing data and the pipeline can't fix it in time. Examples: the pipeline itself is broken; a runaway cost; a security group or WAF rule must change in minutes.
1. Start an incident record (`incident-response.md`).
2. Sign in through the AWS access portal with MFA, choose the account and `Admin`.
3. Make the smallest change that stops the harm. Write down each change as you make it: console page or CLI command, and the time.
4. Within a working day, put the same change in `infra/` as a pull request. Until it merges, the next deploy may undo it, or fail on the difference (CloudFormation drift).
5. CloudTrail keeps every API call made in the session. Attach the session's events to the incident record.

**Never do with Admin, even in an emergency:**
- delete or empty a bucket, a database, a snapshot, a KMS key, a secret or a log group. The exceptions are a `rent-restore-<date>` copy made for a restore drill, and the old instance after a real restore once the incident is closed, with a final snapshot (`backup-restore.md`). Stopping the api and worker for a restore's cutover is also allowed;
- change Object Lock retention (that needs `BreakGlass`);
- turn off CloudTrail or the alarms;
- create access keys.

## Changing evidence retention (BreakGlass)

The evidence bucket keeps each signed document, notice, receipt PDF and audit anchor for the period in `data_retention.financial_and_notices`. Today that is 6 years and **unverified** (CLAUDE.md section 7; counsel under OQ-14 and OQ-49). The bucket uses Object Lock in governance mode, and only `rent-break-glass` may bypass it, so counsel's answer can still change the period.

**Only with counsel's written answer in hand:**
1. **Record the new value in the rules table** as a new row with its effective date, source and `verified` status (`pnpm rules:add`). Never edit the old row.
2. **Change the bucket's default retention** for new objects in `infra/config` (a pull request, applied by the pipeline). That needs no break-glass.
3. **Existing objects need break-glass,** and only to *shorten* their retention; making it longer needs no bypass.
    - Assign yourself `BreakGlass` in IAM Identity Center for the account, sign in, and assume `rent-break-glass`.
    - Run the change as a script that lists the object versions and sets each one's retention with `--bypass-governance-retention`. Run it on staging first, then on production, the backup region's replica included.
    - Keep the script and its output with the record.
4. Remove the `BreakGlass` assignment.
5. Note it in the audit: what was changed, on how many objects, under which rule version.

Retention can never be removed outright, and objects can never be deleted early: the role has no delete permission.

## After any use

- Remove temporary assignments (`BreakGlass`).
- Make sure every change made by hand is now in `infra/`, or was undone.
- Complete the incident record or the retention record.
- If the use followed a suspected compromise, rotate what the session could reach (`secrets-and-keys.md`).
