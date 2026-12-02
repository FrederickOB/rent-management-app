# ADR-015: Infrastructure as code, compute and accounts

- **Status:** Accepted, 2026-11-18 (M12 decisions 2 to 4, approved by the founder).

## Context

M12 deploys the product for the first time, to AWS (ADR-009), in a staging and a production environment. The roadmap asks for infrastructure as code, and ADR-009 asks for it to be parameterised by region so a move stays possible.

Four server processes run today:
- the API and the worker (NestJS);
- the web app and the links pages (Next.js).

Around them:
- clamd scans uploads (M11 decision 6);
- the worker renders PDFs in Chromium (ADR-006);
- the tenant web build is static files (ADR-010).

The team works in TypeScript, and is small.

## Decision

- **Infrastructure as code:** AWS CDK v2 in TypeScript, in `infra/`, one app with a stack set per environment.
    - Stacks are unit-tested in Vitest against the synthesised templates.
    - cdk-nag's AWS Solutions rules run in CI; each suppression carries its reason in code.
    - The region, account and sizes are parameters; nothing names a region in code.
- **Compute:** ECS on Fargate, arm64.
    - **api, web and links:** each a service behind one Application Load Balancer.
    - **The worker:** a service without a load balancer, scaled by queue age.
    - **clamd:** an internal service, reachable only by the API and the worker.
    - **Migrations:** a one-off task, run before each rollout.
- **Edge:** CloudFront in front of every hostname, with AWS WAF.
    - The tenant web build is served from S3.
    - The load balancer accepts only CloudFront, which carries a secret origin header.
    - The API reads the client's address from `CloudFront-Viewer-Address`.
- **Accounts:** AWS Organizations with a management account (billing only), a staging account and a production account.
    - People sign in through IAM Identity Center with MFA.
    - The deploy pipeline (GitHub Actions) assumes a role in each account through OIDC.
    - No long-lived access keys exist.
- **Secrets and keys:**
    - Secrets Manager values are injected into tasks as environment variables, so the application reads its configuration as it does locally.
    - Customer-managed KMS keys per environment: field encryption (envelope keys), RDS, S3 and logs.

## Consequences

- One language across the product and its infrastructure, so the same reviewers can read both, and infrastructure tests run in the same test runner.
- Changes to infrastructure go through review with `cdk diff` on the pull request, and are applied only by the pipeline.
- Fargate removes servers to patch. Chromium and clamd make the worker and scanner images heavy; their tasks are sized for it.
- Separate accounts mean a staging mistake can't reach production data, at the cost of a little more setup.
- CDK ties the infrastructure code to AWS. ADR-009 already chose AWS; moving cloud would mean rewriting `infra/`, not the application.

## Alternatives considered

- **Terraform or OpenTofu.** More portable and widely known, but a second language and toolchain for a team that ships only on AWS.
- **App Runner.** Simpler, but with less control over networking, the internal scanner service and long-running workers.
- **EC2 or EKS.** More control, but servers or a cluster to operate for a small team.
- **One account with two stacks.** Cheaper to start, and hard to separate once production data exists.

## Revisit when

- A second cloud or on-premises hosting in Ghana is required (ADR-009).
- Traffic makes reserved capacity or a different compute model clearly cheaper.
- The team grows enough to want a platform team's tooling.
