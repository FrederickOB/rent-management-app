# Rent Platform

A Ghana-first platform for landlords and agencies: collect rent by MoMo, card and bank, control cash, keep owner ledgers, serve residential and commercial tenants over WhatsApp, SMS, email and an app, and issue legal notices that tenants open and e-sign. The rules every change follows are in [CLAUDE.md](CLAUDE.md). The requirements are in [docs/prd.md](docs/prd.md), the design in [docs/architecture.md](docs/architecture.md), the decisions in [docs/decisions/](docs/decisions/) and the milestone plans in [docs/plans/](docs/plans/).

> **Development only.** Everything below is for local development. The passwords, keys, phone numbers and accounts are fake and must never be used anywhere else. Only fake providers are configured, so nothing is ever really sent.

## Prerequisites

- **Node.js 24 LTS**, the version in `.nvmrc`. With mise: `mise use --global node@24`. With nvm: `nvm install` in the repository.
- **Corepack**, which ships with Node.js 24: run `corepack enable` once. It installs the pnpm version pinned in `package.json` (`packageManager`).
- **Docker** with Compose v2, for PostgreSQL, object storage, Mailpit and the fake providers.
- For the tenant app on a device: Xcode with an iOS 16.4 or later simulator, or Android Studio with an emulator. The web build needs neither.

## First-time setup

```bash
cp .env.example .env
pnpm install
pnpm services:up   # Compose; the first run builds the fake-providers image
pnpm db:migrate
pnpm db:seed       # the Accra demo dataset (CLAUDE.md section 14)
pnpm dev
```

## Daily commands

| Command                                   | What it does                                                                                                                                                                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                | Starts the Compose services, then api, worker, web, links and the tenant app in watch mode                                                                                                                            |
| `pnpm services:up` / `pnpm services:down` | Starts or stops the Compose services                                                                                                                                                                                  |
| `pnpm build`                              | Production builds of web and links, and the tenant app's web export                                                                                                                                                   |
| `pnpm lint` / `pnpm typecheck`            | ESLint (typed rules and the repository's own rules) and TypeScript                                                                                                                                                    |
| `pnpm format` / `pnpm format:check`       | Prettier                                                                                                                                                                                                              |
| `pnpm test`                               | Starts the services, then every unit and integration test (real PostgreSQL with RLS) and the Expo tests                                                                                                               |
| `pnpm test:unit`                          | Unit tests only, no services                                                                                                                                                                                          |
| `pnpm test:e2e`                           | Playwright, one app at a time; keep `pnpm dev` running (links builds and serves its own copy on 3792). It starts missing services but never recreates running ones, so the fake provider keeps the seed's subaccounts |
| `pnpm db:migrate`                         | Applies the SQL migrations as `rent_owner`                                                                                                                                                                            |
| `pnpm db:seed`                            | Loads the demo dataset; idempotent, and refuses any database that is not local                                                                                                                                        |
| `pnpm db:backup` / `pnpm db:restore`      | Local backup and restore ([runbook](docs/runbooks/backup-restore.md))                                                                                                                                                 |
| `pnpm rules:add`                          | Adds a row to the legal and tax rules table (TX-08)                                                                                                                                                                   |

## Ports

| Service                                             | Address                                 |
| --------------------------------------------------- | --------------------------------------- |
| API                                                 | http://localhost:3700 (`/health/ready`) |
| Web: landlord, manager and admin app                | http://localhost:3701                   |
| Links: no-login secure pages                        | http://localhost:3702                   |
| Marketing site (add `?scene=live` to force the 3D)  | http://localhost:3703                   |
| Expo dev server: the tenant app and its web build   | http://localhost:8081                   |
| Fake providers inbox: SMS sign-in codes appear here | http://localhost:4010                   |
| Mailpit: every email the apps send                  | http://localhost:8025 (SMTP on 1025)    |
| PostgreSQL (database `rent`)                        | localhost:54320                         |
| SeaweedFS, the local S3 API                         | http://localhost:8333                   |

## Demo accounts

Created by `pnpm db:seed` (`packages/server/scripts/seed.ts`). All are fictional.

**Staff** sign in to the web app with an email, the password `demo-password-2026` and a TOTP code.

| Email                           | Role                                                                                 | Company                     |
| ------------------------------- | ------------------------------------------------------------------------------------ | --------------------------- |
| `admin@demo.invalid`            | Platform admin                                                                       | Rent Platform               |
| `agency.admin@demo.invalid`     | Agency admin                                                                         | Osu Ridge Property Managers |
| `manager.one@demo.invalid`      | Property manager                                                                     | Osu Ridge Property Managers |
| `manager.two@demo.invalid`      | Property manager                                                                     | Osu Ridge Property Managers |
| `new.manager@demo.invalid`      | Property manager with no TOTP yet: enrols at first sign-in; every seed run resets it | Osu Ridge Property Managers |
| `accountant@demo.invalid`       | Accountant                                                                           | Osu Ridge Property Managers |
| `adviser@demo.invalid`          | Adviser (read-only), sees owner OWN-01's properties                                  | Osu Ridge Property Managers |
| `owner.accra@demo.invalid`      | Owner, agency client (OWN-02): sees ACC-OSU only                                     | Osu Ridge Property Managers |
| `owner.london@demo.invalid`     | Owner, agency client living in London (OWN-01): sees ACC-LEG and ACC-ELG             | Osu Ridge Property Managers |
| `landlord@demo.invalid`         | Owner, self-managing landlord                                                        | Kwabena Owusu-Demo          |
| `approver@demo.invalid`         | Adviser, nominated approver for the landlord                                         | Kwabena Owusu-Demo          |
| `abokobi.landlord@demo.invalid` | Owner, self-managing landlord with `advance_rent_policy = warn` (M5)                 | Abokobi Homes               |
| `abokobi.manager@demo.invalid`  | Property manager                                                                     | Abokobi Homes               |

**TOTP.** Every demo staff member shares one development secret. In an authenticator app, add an account by entering this setup key (time-based, 6 digits, 30 seconds):

```text
OJSW45BNMRSW23ZNORXXI4BNONSWG4TFOQWTEMBSGYWWY33DMFWA
```

The seed also prints it as an `otpauth://` URI. To print the current code without a phone:

```bash
pnpm --filter @rent/api exec node --input-type=module -e "import { generate } from 'otplib'; console.log(await generate({ secret: 'OJSW45BNMRSW23ZNORXXI4BNONSWG4TFOQWTEMBSGYWWY33DMFWA' }))"
```

Or, with oath-toolkit installed: `oathtool --totp -b OJSW45BNMRSW23ZNORXXI4BNONSWG4TFOQWTEMBSGYWWY33DMFWA`. Each staff member also has two single-use backup codes: `demo1-backup` and `demo2-backup`.

**Phone sign-in.** The tenant signs in to the tenant app with `+233 20 000 0021` (or `020 000 0021`); the caretakers sign in to the web app at http://localhost:3701/sign-in/phone with `+233 20 000 0011` (Kojo, assigned to ACC-LEG) and `+233 20 000 0012` (Abena, assigned to ACC-OSU). Codes go to the fake SMS provider: read them in the inbox at http://localhost:4010. A phone gets at most 3 codes in 15 minutes.

**Demo register (M2).** The agency manages `ACC-LEG` (a compound house in Legon: blocks B1 and B2, 12 rooms, one under repair) and `ACC-ELG` (8 flats in East Legon) for OWN-01, and `ACC-OSU` (shops in block G, offices in block F1, one not lettable) for OWN-02. The self-managing landlord has `TEM-EST` (a house in Tema). GhanaPost codes in the demo use the unused `000` area.

**Demo tax and advance rent (M5).** Every seeded receipt carries its rent tax. The pharmacy at `ACC-OSU-G-01` withheld 15% on its first two months' rent: one certificate is confirmed by OWN-02's user, the other waits for `owner.accra@demo.invalid` to confirm it. One GRA payment settles owner A's oldest rent tax item, and OWN-02 has paid one month's VAT. `ACC-LEG-B1-03` was paid six months ahead and the tenant moved out ten days before the seed ran; its early-termination settlement and refund (`lease.refund`) wait for a second person. Abokobi Homes (`ACC-ABK`) has advance warnings on: its tenant paid a year ahead, which is flagged over the limit in the advance-rent compliance report; the main companies stay `off`.

**Demo e-signing (M3).** `ACC-ELG-B1-03` has a lease out for signature: the tenant Kojo Signing (`+233 20 000 0040`) and his guarantor (`+233 20 000 0042`) get their links by SMS in the fake inbox, and Kofi Manager (for the landlord) and Akosua Manager (witness) by email in Mailpit. The worker must be running to render the PDF and send them. Each link opens the signing page on http://localhost:3702; "Send me a code" sends a code to the same inbox. Staff can also hand a link over from the lease (`POST /signing-requests/{id}/signers/{signerId}/link`). `apps/links` calls the API with the key in `LINKS_API_KEY`; locally both sides use a shared development key, which production refuses.

## Tenant app

The tenant app is Expo (SDK 58) and needs **iOS 16.4 or later**. Tenants on older iPhones use WhatsApp and the links pages instead. `pnpm dev` starts its dev server; for Expo's interactive menu (`i` for the iOS simulator, `a` for Android, `w` for the web), run `pnpm --filter @rent/tenant start` in its own terminal. An Android emulator reaches your machine at 10.0.2.2, so start it with `EXPO_PUBLIC_API_URL=http://10.0.2.2:3700`.
