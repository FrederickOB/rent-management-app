# Setting up AWS (M12b, step 1)

- **Status:** M12a, written for the founder and reviewed. Nothing in it has been run yet: it is M12b's first step.
- **Who:** the founder, with the coordinator on a call for steps 8 to 11.
- **Time:** about two hours, plus waiting for DNS and for AWS to approve SMS.
- **Covers:** decisions 4, 5 and 9 of `docs/plans/M12.md`, and ADR-015.

After this runbook, a person never changes AWS by hand. The deploy pipeline (`.github/workflows/deploy.yml`) applies everything else from `infra/`. The only exceptions are the steps marked **by hand, once**.

## What you need before you start

- A card for AWS billing.
- Three email addresses AWS has never seen, one per account. One mailbox with aliases works, for example `aws@`, `aws+staging@` and `aws+production@` on your domain.
- An authenticator app on your phone, or better, two hardware security keys (one is a spare kept somewhere safe).
- The domain, registered.
- The region, from the latency test (`tools/latency-test/README.md`). Until that has run, ADR-009's default applies: eu-west-1, with backups copied to eu-west-2.
- The on-call list: the email addresses and phone numbers that get paged.
- GitHub billing fixed, so Actions can run (M12 plan section 0).

## 1. The management account (billing only)

1. Sign up at aws.amazon.com with the first email address. This becomes the **management account**. It only pays the bills and holds the Organization; nothing runs in it.
2. Sign in as the root user. Open **Security credentials** and add **MFA**: the hardware key, or the authenticator app. Add the second key as a spare.
3. Never create access keys for the root user.
4. In **Billing → Budgets**, create a monthly cost budget with email alerts at 80% and 100%. The plan's guide is about US$700 a month for both environments (M12 plan section 8).

## 2. The Organization and two accounts

1. In **AWS Organizations**, choose **Create an organization** with all features.
2. **Add an AWS account** twice, creating a new account each time:
    - `rent-staging`, with the `aws+staging@` address;
    - `rent-production`, with the `aws+production@` address.
3. Write down each account's 12-digit **account ID**. They go into `infra/config/staging.ts` and `infra/config/production.ts` (step 8).
4. In **IAM → Root access management**, turn on centralised root access for the member accounts and remove their root credentials. Nobody then signs in to staging or production as root.
5. **Audit trail:** you set up nothing by hand. Each member account's Data stack creates its own CloudTrail trail: multi-Region, read and write management events, and writes to the evidence buckets, kept 400 days in production. The management account keeps only AWS's 90-day event history. An organization trail would also cover it and be beyond a member account's admins' reach, but it needs a separate log-archive account, so it is left for later.

## 3. People sign in through IAM Identity Center, with MFA

1. Open **IAM Identity Center** in the primary region and choose **Enable**.
2. Under **Settings → Authentication**, require MFA **every time** someone signs in, and allow security keys and authenticator apps.
3. Create a user for yourself, and one for each engineer who needs access.
4. Create **permission sets**:

    | Name | Policy | Session | Used for |
    | --- | --- | --- | --- |
    | `Admin` | AWS managed `AdministratorAccess` | 1 hour | This runbook's by-hand steps, and emergencies |
    | `ReadOnly` | AWS managed `ReadOnlyAccess` | 8 hours | Looking at dashboards, logs and alarms |
    | `BreakGlass` | Inline: allow `sts:AssumeRole` on `arn:aws:iam::*:role/rent-break-glass` | 1 hour | Changing evidence retention after counsel answers (`docs/runbooks/break-glass.md`) |

    The `rent-break-glass` role is created by the Data stack. It trusts only the `BreakGlass` permission set, so the name must be exactly `BreakGlass`.
5. Assign yourself `Admin` and `ReadOnly` on both member accounts. Assign `BreakGlass` only when it is needed, and remove it afterwards.
6. On your computer, install the AWS CLI v2 and run `aws configure sso`. Make two profiles: `rent-staging-admin` and `rent-production-admin`.

## 4. Only if the region is Cape Town (af-south-1)

af-south-1 is an opt-in region.

1. In each member account, open **Account → AWS Regions** and **Enable** Cape Town. It can take a few minutes.
2. Before `infra/config` names it, confirm in each account's console that these all run there:
    - RDS for PostgreSQL 18 (or 17);
    - S3 with Object Lock;
    - KMS multi-Region keys;
    - Secrets Manager;
    - ECS Fargate on arm64;
    - SNS text messages to Ghana;
    - RDS automated-backup replication from Cape Town to the backup region (not every region pair supports it).

    ADR-009 picks af-south-1 only if they do.

## 5. Text messages for paging

Alarms page by SMS through Amazon SNS (decision 11). New accounts start in the SMS sandbox, which only sends to verified numbers.

In each member account, in the region of each alert topic (us-east-1, and the primary region):

1. Open **SNS → Text messaging (SMS)** and **request production access**. Ask for transactional messages to Ghana and to the on-call numbers' countries. AWS answers within a day or so.
2. Set a monthly SMS spending limit, for example US$20.

## 6. GitHub

The repository is `FrederickOB/rent-management-app`.

1. **The OIDC subject.** The deploy roles trust a token only when it names the repository, the GitHub environment and the branch together. Turn that on once (it needs the GitHub CLI, signed in as an admin):

    ```bash
    gh api -X PUT repos/FrederickOB/rent-management-app/actions/oidc/customization/sub \
      -F use_default=false \
      -f 'include_claim_keys[]=repo' -f 'include_claim_keys[]=context' -f 'include_claim_keys[]=ref'
    ```

2. **Environments** (Settings → Environments):
    - `staging`: deployment branches limited to `main`.
    - `production`: deployment branches limited to `main`, with you as a **required reviewer**. Every production deploy then waits for your approval.
3. **Branch protection** on `main`: pull requests only, and the CI checks required, including **Infrastructure**.
4. Leave the repository variable **`AWS_DEPLOY_ENABLED`** unset until step 11. Until it is `true`, the deploy workflow does nothing.

No AWS access keys go into GitHub, ever. The workflow gets short-lived credentials through OIDC.

## 7. The CloudFront prefix list

The load balancer accepts only CloudFront's addresses (decision 13), through a managed prefix list whose ID differs per region. In each member account, as `Admin`, in the primary region, run:

```bash
aws ec2 describe-managed-prefix-lists \
  --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing \
  --query 'PrefixLists[0].PrefixListId' --output text --profile rent-staging-admin
```

Copy the `pl-…` value into `cloudFrontOriginPrefixListId` for that environment.

## 8. Fill in `infra/config` (a pull request)

The coordinator does this with you. Every value marked `M12b` in `infra/config/staging.ts` and `infra/config/production.ts`:

| Setting | Value |
| --- | --- |
| `account` | the account ID from step 2 |
| `region`, `backupRegion` | the latency test's region; backups go to eu-west-2 if the region is eu-west-1, otherwise to eu-west-1 |
| the domain (`M12B_DOMAIN` in `config/placeholders.ts`) | your domain. Production uses `app.`, `pay.`, `my.` and `api.`; staging puts the same names under `staging.` |
| `cloudFrontOriginPrefixListId` | from step 7 |
| `alerting.emails`, `alerting.smsNumbers` | the on-call list (phones in `+233…` form) |
| `appSettings.opsAlertEmail` | where the apps' own ops alerts go |

`apps/tenant/eas.json` uses the same placeholder domain; replace it in the same pull request.

`pnpm --filter @rent/infra placeholders` lists what is still missing. The deploy workflow refuses to run while anything is.

## 9. Bootstrap CDK in each account (by hand, once)

CDK needs a small bootstrap stack in each region it deploys to: the primary region, the backup region and us-east-1 (CloudFront's certificate and firewall live there). As `Admin`:

```bash
cd infra
for profile in rent-staging-admin rent-production-admin; do
  account="$(aws sts get-caller-identity --profile "$profile" --query Account --output text)"
  node_modules/.bin/cdk bootstrap --profile "$profile" \
    "aws://$account/eu-west-1" "aws://$account/eu-west-2" "aws://$account/us-east-1"
done
```

Replace the regions with the chosen ones. The pipeline's deploy role lives in the same account, so no `--trust` is needed. Its policy lets it use exactly these bootstrap roles.

## 10. The first stacks (by hand, once)

The pipeline can't create the role it signs in with, and the domain has to point at AWS before any certificate can be issued. So, as `Admin`, for each environment (staging first):

```bash
cd infra
node_modules/.bin/cdk deploy -c environment=staging -c imageTag=unreleased \
  Rent-Staging-Pipeline Rent-Staging-Dns --exclusively --profile rent-staging-admin
node_modules/.bin/cdk deploy -c environment=production -c imageTag=unreleased \
  Rent-Production-Pipeline Rent-Production-Dns --exclusively --profile rent-production-admin
```

Then delegate DNS, in this order:

1. **Production:** the `Rent-Production-Dns` stack prints four **NameServers**. At your registrar, set the domain's name servers to exactly those four.
2. **Staging, a pull request:** `Rent-Staging-Dns` prints its own four. Add them to `delegations` in `infra/config/production.ts` as `{ name: 'staging', nameServers: [...] }`, and merge. `pnpm --filter @rent/infra placeholders` keeps flagging production until this is done.
3. **Staging, by hand, once:** the pipeline would only deploy production's DNS after staging, and staging's certificates can't be issued until production's DNS delegates `staging.<domain>`. So deploy that one stack yourself:

   ```bash
   cd infra
   node_modules/.bin/cdk deploy Rent-Production-Dns --exclusively \
     -c environment=production -c imageTag=unreleased --profile rent-production-admin
   ```

4. Wait until `dig NS <domain>` shows production's servers and `dig NS staging.<domain>` shows staging's. Usually under an hour; at worst two days. Only then go on to step 11.

## 11. Switch the pipeline on

1. Set the repository variable `AWS_DEPLOY_ENABLED` to `true`.
2. Merge to `main`, or run **Deploy** by hand. The workflow then does everything else, in this order:
    1. it builds and scans the images;
    2. it deploys staging's stacks;
    3. on the first release only, it bootstraps the database (roles and database), then runs the migrations;
    4. it rolls the services, uploads the tenant web build and runs the smoke checks.
3. Confirm each SNS **email subscription**: AWS sends a confirmation link to every on-call address.
4. When staging is green, approve **production** in the workflow run.

## What this runbook leaves to others

- **Deploy, rollback, rotating secrets and keys, the first restore from AWS backups, and break-glass access:** `docs/runbooks/deploy.md`, `secrets-and-keys.md`, `backup-restore.md` and `break-glass.md`.
- **The M12b checks:** staging e2e, Lighthouse, the load test, the drills, the restore timing and the paging test (M12 plan section 1, items 10 to 13).
