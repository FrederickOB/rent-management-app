# Architecture decision records

One page per decision: context, decision, consequences, alternatives, and when to revisit. A decision changes only through a new ADR that supersedes the old one.

| ADR | Decision | Status |
| --- | --- | --- |
| [ADR-001](ADR-001-stack.md) | TypeScript; NestJS, Next.js, Expo; PostgreSQL with Drizzle; pnpm and Turborepo | Accepted |
| [ADR-002](ADR-002-multi-tenancy-rls.md) | Shared schema with forced Row Level Security | Accepted; amended by ADR-016 |
| [ADR-003](ADR-003-ledger.md) | Double-entry books, accrual by rent period, append-only | Accepted |
| [ADR-004](ADR-004-money.md) | Integer pesewas, basis points, half-up rounding, largest remainder | Accepted |
| [ADR-005](ADR-005-jobs-outbox.md) | pg-boss with a transactional outbox | Accepted |
| [ADR-006](ADR-006-documents.md) | HTML templates to PDF in Chromium, SHA-256, write-once storage | Accepted |
| [ADR-007](ADR-007-esignature.md) | In-house e-signature confirmed by one-time code | Accepted, pending counsel |
| [ADR-008](ADR-008-settlement.md) | Rent settles directly to landlords and agencies | Accepted, pending providers |
| [ADR-009](ADR-009-hosting-region.md) | AWS region chosen by a latency test | Proposed |
| [ADR-010](ADR-010-tenant-app-expo.md) | Expo tenant app for iOS, Android and web | Accepted |
| [ADR-011](ADR-011-authentication.md) | Better Auth for staff, tenants and caretakers | Accepted; M1 spike passed |
| [ADR-012](ADR-012-shared-server-package.md) | Shared NestJS modules in `packages/server` | Accepted |
| [ADR-013](ADR-013-local-object-storage.md) | SeaweedFS as the local S3 store (MinIO archived) | Accepted |
| [ADR-014](ADR-014-api-contracts.md) | API contracts with oRPC | Accepted |
| [ADR-015](ADR-015-infrastructure.md) | AWS CDK in TypeScript; ECS on Fargate behind CloudFront; separate staging and production accounts | Accepted |
| [ADR-016](ADR-016-system-role-without-bypassrls.md) | The system role reaches company rows through explicit policies, not BYPASSRLS (RDS) | Accepted |
| [ADR-017](ADR-017-design-system.md) | Shared design tokens in `packages/tokens`; shadcn in the web app only | Accepted |
| [ADR-018](ADR-018-bolder-visual-language.md) | Evergreen primary actions, heroes, depth and larger figures on the same tokens; amends ADR-017 | Accepted |
| [ADR-019](ADR-019-tenant-motion-and-depth.md) | Motion, a floating tab bar and a hero's gradient in the tenant app; Reduce motion turns motion off; no figure animates; amends ADR-018 point 4 | Accepted |
| [ADR-020](ADR-020-web-motion-and-depth.md) | Motion and depth in the web app by CSS only; reduced motion turns it off; no figure animates; the no-login pages stay still; amends ADR-018 point 4 and ADR-019 point 8 for `apps/web` | Accepted |
| [ADR-021](ADR-021-marketing-site-3d.md) | A static public marketing site in `apps/marketing`; one live three.js scene on capable devices, rendered stills everywhere else; CSS motion, off under reduced motion | Accepted |
