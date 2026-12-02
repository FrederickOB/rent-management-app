# Secrets and keys

- **Status:** M12a. The secrets, keys and checks below are built. The values are created in M12b, when the AWS accounts exist (`aws-setup.md`). The auth-secret sections were written with the identity work, the rest with the infrastructure (M12 decision 7, plan section 4.5).
- **Covers:** every secret value and encryption key the deployed product uses, where each lives, how to rotate it, and what a rotation affects.
- **Rules that never bend:**
    - Secrets live in AWS Secrets Manager, never in the repository, an image or a chat message. Only `.env.example`, with published development values, is committed.
    - Each task gets only the secrets it uses.
    - A rotation goes through the deploy pipeline (`deploy.md`), never by editing a running task.

## Where they live

- **Name:** each environment's secrets are named `/<env>/rent/<name>`, for example `/production/rent/links-api-key`.
- **How tasks get them:** ECS injects each one into its task as an environment variable at start, so the apps read configuration the same way locally and on AWS.
- **A changed value reaches a task only when it restarts.** So a rotation ends with a **restart**: GitHub **Actions → Deploy → Run workflow** on `main`, with `environment` and `restart`. Use `api,worker` for most secrets, or `all` for `LINKS_API_KEY`, which links reads too. It builds and migrates nothing, rolls the services on their current images, runs the smoke checks, and goes through production's approval like any deploy (`deploy.md`). The database logins need none; their weekly restart covers them.
- **Generating a value:** use `aws secretsmanager get-random-password --password-length 64 --exclude-punctuation --query RandomPassword --output text`, letters and digits only. Some secrets travel in a callback URL's query string (`?secret=`), where `+` or `/` would break them. The blind-index key is the exception (its own section).

| Secret or key | Read by | Rotation | Downtime |
| --- | --- | --- | --- |
| Database logins (master, `rent_owner`, `rent_app` logins) | the bootstrap task, the migration task, api and worker | automatic, every 30 days | none |
| KMS field-encryption key | api and worker, through KMS | automatic, yearly | none |
| `BLIND_INDEX_MASTER_KEY` | api and worker | never, without a re-index | not supported yet |
| `BETTER_AUTH_SECRET` (+ `BETTER_AUTH_SECRETS`) | api and worker | by hand: a PR, then restarts | none |
| `SIGN_IN_HASH_SECRET` (+ `_PREVIOUS`) | api and worker | by hand | none |
| `LINK_CODE_SECRET` (+ `_PREVIOUS`) | api and worker | by hand | none |
| `BROADCAST_PREVIEW_SECRET` | api and worker | by hand | none (a preview is redone) |
| `LINKS_API_KEY` | links, api and worker | by hand | a few minutes of links-page errors |
| Origin-verify header (`/<env>/rent/edge/origin-verify-v<n>`) | CloudFront and the load balancer | three pull requests | none |
| Provider credentials and webhook secrets | api and worker | at the provider, then by hand | webhooks retried |
| The local dump key (`~/.config/rent-platform/backup.key`) | `pnpm db:backup` and `db:restore` | by hand | none |

## Database logins

- **The master login** is used only by the bootstrap task; no person uses it directly (`break-glass.md`). **`rent_owner`** is given only to the migration task. **The services** use `rent_app`, which can't log in itself. Two login roles that are members of it, `rent_app_login` and `rent_app_login_clone`, take turns.
- **Rotation is automatic.** Every 30 days, Secrets Manager's alternating-users rotation sets a new password on the login not in use and switches the secret to it. The other login's password still works, so running tasks keep their connections and can open new ones. A weekly forced restart of api and worker picks up the current secret long before the next rotation changes the old login's password. The master and `rent_owner` rotate the same way, but with one login each; their tasks fetch the secret when they start.
- **If a database password leaks:** in the Secrets Manager console, choose **Rotate secret immediately** on it. Then restart `api,worker`, so every task picks up the new value. Rotate the other login of the pair too, so the old password stops working everywhere.

## KMS keys

Four customer-managed keys per environment (field encryption, database, storage, logs), each with automatic yearly rotation.

- **Rotation keeps old data readable.** AWS keeps the earlier key material and uses it to decrypt what it encrypted; nothing needs re-encrypting.
- **The field-encryption key protects ID, bank and MoMo numbers** (envelope encryption, CLAUDE.md section 10).
    - Each wrapped data key records the key id that made it, so even a move to a *different* key keeps old values readable while the old key exists.
    - **Never schedule a field-encryption key for deletion.** Every value it wrapped would be lost for good.
    - It is a multi-Region key with a replica in the backup region, so a restore there can still decrypt.
- **Nobody deletes a KMS key.** It would take `Admin` access and AWS's waiting period, and CloudTrail would record it (`break-glass.md`).

## The blind-index key

`BLIND_INDEX_MASTER_KEY` keys the hashes that let us look up an encrypted ID number or phone without decrypting every row (CLAUDE.md section 10).
- It is 32 random bytes, written as 43 letters and digits.
- Changing it breaks every lookup until all those hashes are recomputed. **There is no re-index tool yet** (M12 section 10), so it is never rotated.
- **If it leaks on its own**, it reveals nothing: it is a keyed hash, not an encryption key.
- **If it leaks together with a copy of the database**, an attacker could confirm guesses of ID numbers against the hashes. That is a breach (`breach-response.md`), and the re-index tool becomes urgent.

## Better Auth and the hashing secrets

Until M12, `BETTER_AUTH_SECRET` did everything. It signed cookies, encrypted every staff authenticator, and keyed the sign-in code hashes, the link code hashes and the broadcast preview MAC, so rotating it locked out every staff authenticator. M12 splits it four ways.

| Secret | What it protects | Stored values that depend on it |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` (rotated with `BETTER_AUTH_SECRETS`) | Better Auth's own: the session cookie, the sign-in challenge cookie, and the encryption of every authenticator (TOTP) secret | Authenticator secrets (`two_factor.secret`); live session cookies |
| `SIGN_IN_HASH_SECRET` (+ `_PREVIOUS` during a rotation) | Keyed hashes for signing in: phone sign-in codes (10 minutes), backup codes, sign-in rate-limit keys, the address hash in `auth.signed_in` | Backup codes; phone codes in flight |
| `LINK_CODE_SECRET` (+ `_PREVIOUS` during a rotation) | Keyed hashes for secure links: one-time codes on signing, notice, job-sheet and pay pages; the address and destination hashes behind the links, pay, receipt, webhook and messaging limits | Link codes in flight (10 minutes) |
| `BROADCAST_PREVIEW_SECRET` | The MAC on a broadcast's preview token (minutes) | Nothing kept |

The API and worker check these at start under `NODE_ENV=production`, so staging too:
- each of the four is set, at least 32 characters;
- none is a published development value (`dev-only…`);
- no value serves two purposes, and a `_PREVIOUS` value differs from its current one.

Locally and in CI, the three new secrets are unset and fall back to `BETTER_AUTH_SECRET`, so existing databases, seeds and tests keep working.

### How these rotations run

Three variables exist only during a rotation: `BETTER_AUTH_SECRETS`, `SIGN_IN_HASH_SECRET_PREVIOUS` and `LINK_CODE_SECRET_PREVIOUS`. Each comes from a secret **you create by hand**, because its value depends on the current one. A one-line pull request then adds the variable's name to `rotationVariables` in `infra/config/<env>.ts`, and the pipeline injects it into api and worker. The steps below use three terms:
- **PR:** that one-line change, merged to `main`. The pipeline deploys and rolls api and worker; production waits for your approval.
- **Value:** you, signed in as `Admin` in the primary region, write a secret with the AWS CLI.
- **Restart:** `restart=api,worker` (`deploy.md`), with no PR.

**Commands:** set `E` (staging or production), `P=rent-$E-admin` and `R` (the primary region).
- A new random value: `aws secretsmanager get-random-password --password-length 64 --exclude-punctuation --query RandomPassword --output text --profile $P --region $R`.
- Read values into shell variables and never print them.

**Why the order matters:** the API refuses to start when a `_PREVIOUS` value equals its current one. So the `_PREVIOUS` variable is added in the same roll that brings the new current value. **Rotate in a quiet hour (Accra night).** During the roll, a code hashed by a new task (current = new value) fails on an old task, which doesn't know the new value yet. It counts as a wrong code, and repeated wrong codes can lock a link. The roll takes minutes.

Put the new value in just before that roll starts: in production, while the run waits for your approval; in staging, right after merging, while the images build. A task that starts in between gets the new value without the previous one, so keep that window to minutes. Do staging first, then production.

### Rotating `BETTER_AUTH_SECRET`

Better Auth 1.7 rotates its own secret with a versioned list, `BETTER_AUTH_SECRETS=<version>:<secret>,…`, current first.
- **Encryption:** new cookies and new authenticator secrets use the current version. An encrypted value records its version (`$ba$<version>$…`), so every listed version still decrypts what it made. `BETTER_AUTH_SECRET` stays set; once the list exists, it decrypts only values made before versioning began.
- **Cookies:** Better Auth checks a cookie only against the current version. So that nobody is signed out, the API re-signs a cookie made with another listed key (or with `BETTER_AUTH_SECRET`) with the current one before anything reads it (`resignedCookieHeader`).

**What a rotation affects:** nobody is signed out, and no authenticator stops working, while the older keys stay listed. Removing an older key later has two effects:
- **Sessions end** if their cookie was signed with the removed key: those created before the rotation and still alive. A browser or phone keeps the cookie it was given at sign-in, so this reaches back as far as the longest session: 12 hours for staff, 180 days for tenants.
- **Authenticator secrets** it encrypted become unreadable, unless the re-encryption in step 3 has moved them.

**First rotation (no downtime).** A rolling restart runs old and new tasks side by side, so every task accepts the new key before any task signs with it.
1. **Introduce (value, then PR).**
    - Create `/$E/rent/better-auth-secrets` with the value `0:<old>,1:<new>`, where `<old>` is the current `/$E/rent/better-auth-secret` and `<new>` is a new random value. The current key comes first.
    - Then the PR adding `'BETTER_AUTH_SECRETS'`. After the roll, every task accepts cookies signed with the new key, and nothing is signed with it yet.
2. **Switch (value, then restart).** Set `better-auth-secrets` to `1:<new>,0:<old>`, then restart. Tasks before and after the restart accept each other's cookies, so nobody is signed out during the roll.
3. **Re-encrypt** the authenticators with the current version, once, as `Admin`, after step 2's restart. The deploy role can't run it.
    - `td` and `sg` are the outputs `ApiTaskDefinition` and `ApiSecurityGroup` of `Rent-<Env>-App`; `subnets` is the output `TaskSubnets` of `Rent-<Env>-Cluster`.
    - Run:

      ```bash
      aws ecs run-task --cluster rent-$E --task-definition "$td" --launch-type FARGATE \
        --network-configuration "awsvpcConfiguration={subnets=[$subnets],securityGroups=[$sg],assignPublicIp=DISABLED}" \
        --overrides '{"containerOverrides":[{"name":"api","command":["/bin/sh","-c","cd /app/packages/server && /app/apps/api/node_modules/.bin/tsx --tsconfig tsconfig.runtime.json scripts/identity-reencrypt.ts"]}]}' \
        --profile $P --region $R
      ```

    - Its output is in the log group `/rent/$E/api`. It prints counts, records `auth.authenticator_secrets_reencrypted` in the platform's chain, and is safe to run twice. Before step 4, "unreadable" must be 0, and so must "changed while this ran": a person who re-enrolled during the run is left as they are and counted, and the script exits 1. Run it again until both are 0.
4. **Retire (value, then restart),** once the longest session has passed (180 days, or sooner if signing those tenants out is acceptable).
    - Set `better-auth-secrets` to `1:<new>`, and `better-auth-secret` to `<new>`.
    - Then restart. (The same value in both is allowed: they're one purpose.)
    - **`BETTER_AUTH_SECRETS` stays in `rotationVariables` for good.** What Better Auth encrypted after step 2 records its key version, so removing the list would make it unreadable.

**Later rotations need no PR,** since the list is already injected. Each step is a value, then a restart:
1. introduce, `1:<v1>,2:<new>`;
2. switch, `2:<new>,1:<v1>`;
3. re-encrypt, as in step 3;
4. retire, `2:<new>`.

**After a suspected leak of the key:** do step 4 at once.
- **Rotate** with steps 1 and 2 (one restart is enough if signing some devices out during the roll is acceptable), re-encrypt (step 3), then remove the leaked version straight away. That signs out everyone whose cookie it signed.
- **To sign out everyone,** use the platform-wide sign-out below.
- **A leaked key alone can't sign anyone in:** a session also needs the random token stored in the database.
- **A leaked key together with a copy of the database** reveals the authenticator secrets, so every staff member re-enrols (`lost-authenticator.md`, for everyone).

### Rotating `SIGN_IN_HASH_SECRET`

**What a rotation affects:**
- **Codes:** with the previous value in `SIGN_IN_HASH_SECRET_PREVIOUS`, phone codes sent just before the rotation still work, and so do backup codes made before it. New hashes use the current value.
- **Rate limits:** sign-in rate-limit counters start again (each window is at most a day).
- **Audit:** the sign-in audit's address hash changes, so the same address hashes differently before and after.

**Steps:**
1. **Value:** create `/$E/rent/sign-in-hash-secret-previous` holding the current value of `/$E/rent/sign-in-hash-secret`. If it's left from an earlier rotation, put the value instead.
2. **PR:** add `'SIGN_IN_HASH_SECRET_PREVIOUS'`.
3. **Value, just before the roll:** put a new value in `/$E/rent/sign-in-hash-secret`. The roll starts tasks with the new current value and the old one as previous.
4. **Ask staff to make new backup codes:** Profile, two-step sign-in, new backup codes, with their password and a current code. Only the hashes of backup codes are stored, so they can't be re-hashed: old ones work only while `_PREVIOUS` stays set. Anyone left with only old codes who then loses their authenticator follows `lost-authenticator.md`.
5. **PR, after about 30 days:** remove `'SIGN_IN_HASH_SECRET_PREVIOUS'`.
6. **Optionally,** once step 5 has rolled in that environment, delete the `-previous` secret (with a 7-day recovery window). Deleting it earlier stops new tasks from starting.

**After a suspected leak together with the database:** backup codes could be guessed offline. Put a new value in `sign-in-hash-secret` and restart, with no `_PREVIOUS` and no PR, so every old backup code stops working at once. Then ask every staff member to make new ones.

### Rotating `LINK_CODE_SECRET`

**What it affects:**
- With `LINK_CODE_SECRET_PREVIOUS` set, a code sent just before the rotation still works.
- The per-address and per-destination limit counters on links, pay, receipt, webhook and messaging pages start again (windows of 15 minutes to a day).
- Nothing long-lived depends on it.

**Steps** (as for `SIGN_IN_HASH_SECRET`, without the backup codes):
1. **Value:** create `/$E/rent/link-code-secret-previous` holding the current value of `/$E/rent/link-code-secret`.
2. **PR:** add `'LINK_CODE_SECRET_PREVIOUS'`.
3. **Value, just before the roll:** put a new value in `link-code-secret`.
4. **PR, any time after 15 minutes** (codes live 10): remove it.
5. **Optionally,** once step 4 has rolled, delete the `-previous` secret.

### Rotating `BROADCAST_PREVIEW_SECRET`

A broadcast previewed in the last few minutes but not yet sent is refused when sent ("Who this reaches has changed since the preview: preview it again"), and the sender previews again. Set a new value and restart `api,worker`; no overlap is needed.

## `LINKS_API_KEY`

The links pages send it on every call to the API. Each side accepts exactly one value, so during a rotation's rolling restart some links tasks and API tasks disagree. For a few minutes some links pages show an error, and a tenant who retries gets through.
1. Choose a quiet hour (Accra night).
2. Set a new value. Restart `all`.
3. Open a pay page and a notice page from a test tenant to check.

Accepting a previous key during the roll would remove the errors. It isn't built (M12 section 10).

## The origin-verify header

CloudFront adds the header `x-origin-verify` to every request to the load balancer, and the load balancer refuses requests without an accepted value, so nobody can reach the apps around the edge.
- **Where it lives:** each version is its own secret, `/<env>/rent/edge/origin-verify-v<n>`, created by the Edge stack when config first names it.
- **Which versions count:** `originVerify: { sent, accepted }` in `infra/config/<env>.ts` says which version CloudFront sends and which the load balancer accepts (at most two).
- **Why a pull request, not a value change:** CloudFormation reads a secret only when its template changes, so changing a value alone does nothing. Each step below is a pull request that changes the config.

**Rotation: three pull requests, three deploys, no gap.** Staging first, then production.
1. **Accept both.** Set `accepted: [<old>, <new>]` (for example `[1, 2]`) and merge.
    - The deploy creates the new secret with a random value.
    - The load balancer then accepts either version. CloudFront still sends the old one.
2. **Send the new one.** Once step 1 has finished deploying, set `sent: <new>` and merge. Only CloudFront changes; both versions are accepted throughout.
3. **Drop the old one.** Set `accepted: [<new>]` and merge.
    - The load balancer accepts only the new version.
    - The old secret stays, unused, so a version number is never reused.

**Never combine steps 1 and 2 in one deploy.** The pipeline deploys CloudFront's stack before the load balancer's. CloudFront would send the new version for several minutes before it was accepted, and every request would get a 403.

Rotate it once a year, or at once if it may have leaked: a leaked value lets someone reach the load balancer around the WAF.

## Provider credentials and webhook secrets

Each provider credential changes at the provider and then here:
- Paystack's secret key;
- Meta's access token, app secret and verify token;
- Hubtel's client id and secret;
- Postmark's server token;
- Expo's access token;
- our `SMS_*_WEBHOOK_SECRET` and `EMAIL_*_WEBHOOK_SECRET`, which the providers send back on their callbacks.

**Steps:**
1. Create the new credential at the provider, or set the new callback URL secret there.
2. Put it in its secret here. Restart `api,worker`.
3. Remove the old one at the provider.

Webhooks signed with the old secret during the gap are refused. Providers retry them, and the daily reconciliation catches anything missed (`payments-reconciliation.md`, `failed-webhooks.md`).

A **live** Paystack key (`sk_live_…`) is refused unless `LIVE_RENT_COLLECTION` is enabled and names who enabled it. That waits for counsel's opinion (OQ-03).

## The local dump key

`pnpm db:backup` encrypts every dump with AES-256-GCM. The key is `~/.config/rent-platform/backup.key`, made with mode 0600 on first use (or `BACKUP_KEY_FILE`). **Without the key, the dumps can't be read.**
- Keep a copy in your password manager, as a secure note, and nowhere else.
- To rotate it, make a new key file. Dumps made with the old key need the old key, so keep it until those dumps are deleted.
- Production's backups are RDS's own (encrypted with the database's KMS key), not these dumps (`backup-restore.md`).

## Signing everyone out (incidents)

For when sessions must end everywhere at once: a suspected cookie-key leak, a compromised staff device you can't identify, or an attacker inside the platform.
1. **A platform admin asks.** Console, People, "Sign everyone out", with the reason (the incident and its ticket). Nothing ends yet: the request waits for a second platform admin. API: `POST /api/v1/platform/sessions/revoke-all`.
2. **A second platform admin approves** in Approvals. The person who asked can never approve it; the database refuses that too.
3. **On approval, every session ends in one transaction:** staff, tenants, caretakers and platform admins, the approvers included. Sign-ins half-way through end too.
    - Tenants' app registrations go with their sessions, so they get no app notifications until they sign in again. Messages reach them by WhatsApp, SMS or email where they've agreed to it.
    - The platform's audit chain records `auth.sessions_revoked_platform_wide`: the reason, who asked, and how many sessions and sign-ins ended.
4. **Everyone signs in again:** staff with password and authenticator code, tenants and caretakers with a phone code.

**What it doesn't end, and what nobody is told:**
- Password-reset links, invitations and phone codes already sent stay valid until they expire: 10 minutes for codes, days for invitations. If an attacker may hold one, also follow `lost-authenticator.md` for the people concerned.
- **The second platform admin gets no message** that a request is waiting. Call or message them yourself, and confirm out of band that the request is yours.

**With only one platform admin** (OQ-29), the request waits out the platform's 24-hour cooling-off, then its initiator confirms it with their own authenticator code. In a real incident that is too slow, so **keep a second platform admin**. Until there is one:
- end the affected people's sessions one by one with `pnpm identity:recover revoke-sessions --person <id> --reason "…" --operator <your email>` (`lost-authenticator.md`);
- rotate `BETTER_AUTH_SECRET` (above) to end every session signed with a leaked key.
