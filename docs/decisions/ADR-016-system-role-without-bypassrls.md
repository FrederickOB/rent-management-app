# ADR-016: The system role without BYPASSRLS

- **Status:** Accepted, 2026-11-19 (founder, during M12a's independent review). Amends ADR-002.

## Context

ADR-002's system paths are `SECURITY DEFINER` functions owned by the role `rent_system`. They are used for webhook intake, schedulers, the platform console and support grants. By M12 there are about 91 of them, in 28 migrations. Today they reach every company's rows because `rent_system` has the `BYPASSRLS` attribute.

That attribute can't exist on AWS RDS for PostgreSQL, where ADR-009 and ADR-015 put the product:
- RDS gives its master user `CREATEROLE` and `CREATEDB` but not `BYPASSRLS`. That attribute belongs to AWS's own administration role.
- Since PostgreSQL 16, only a role that has `BYPASSRLS` may create or grant it.

So the RDS bootstrap can't create `rent_system` as ADR-002 assumed. It worked locally only because the local cluster's bootstrap runs as a true superuser. M12a's independent review found this before the first deployment.

## Decision

- **`rent_system` has no `BYPASSRLS`, in every environment:** RDS, local Docker and CI. Local and CI databases are set up the way RDS must be, so every integration test proves the RDS behaviour.
- **Every row-level-security table gets one policy for the system role, `system_access`:** `TO rent_system USING (current_user = 'rent_system') WITH CHECK (current_user = 'rent_system')`. A system function, running as its owner `rent_system`, reaches the rows it reached before, through an explicit policy instead of an attribute.
    - **Why it tests `current_user` and not `true`:** `rent_owner` is a member of `rent_system`, so that migrations can hand functions to it, and a policy applies to every member of its role. With `true`, the owner's queries, and the owner's own definer functions that the application calls (`audit.append`, among others), would have seen every company. `current_user` is `rent_system` only inside the system role's own functions. Every view runs with its caller's rights, and a check asserts it.
- **Every other policy names the roles it applies to: `rent_app`, `ledger_writer` and `rent_owner`.** Those are exactly the roles the policies constrained before, minus the system role. This covers the company policy and the restrictive policies that narrow scoped sessions (tenant, caretaker and property scope; ADR-002's defence in depth).
    - The application's view is unchanged, with the same predicates.
    - The system role meets none of these policies, which it bypassed before. That also avoids a loop: the company policy calls a function that, for a platform admin, runs as the system role and reads the company table again.
    - Any other role meets no policy and sees nothing.
- **0069's policy on `webhook_inbox` is dropped:** `system_functions`, `TO rent_system USING (true)`, also reached the owner, for the reason above. `system_access` replaces it.
- **Checks:**
    - The migration fails if any table under row-level security lacks `system_access`, or any policy still applies to every role.
    - The RLS integration tests assert that the system role has no `BYPASSRLS`, every table has `system_access`, every other policy names the three application-side roles, no application role inherits the system role (or the reverse), and every view runs with its caller's rights.
    - A later migration that turns row-level security on by hand must call `app.apply_policy_roles`; a unit test checks the migrations for it.
- **Unchanged:**
    - the application role has no `BYPASSRLS` and sees one company per transaction;
    - the system paths stay narrow functions, each granted to the role that needs it;
    - no application code calls `rent_system` directly.

## Consequences

- The product can run on RDS. The bootstrap creates `rent_system` without the attribute.
- What the system role can reach is now visible in the schema: a policy per table, not one role attribute.
- **A new table must also get the system policy,** or a system function silently sees no rows there. The CI check catches it.
- The application's isolation is unchanged. The cross-company and scope integration tests, run as the application role, keep proving it.
- **Migration 0085 adds the policies and names the roles on every other policy.** A database still before 0085 doesn't work on a cluster without `BYPASSRLS`: its system functions see no rows or are refused. So migrate an older database, or a restored dump, before using it.
- **Developers' local clusters** keep the old attribute until a superuser removes it (`ALTER ROLE rent_system NOBYPASSRLS`, or running `packages/db/sql/bootstrap.sql` again) after migrating. Fresh local Docker clusters and CI start without it.
- **The bootstrap for RDS** also grants the database's privileges as its owner. As the master user it couldn't, and the grants would have silently changed nothing.

## Alternatives considered

- **Run PostgreSQL ourselves (EC2, or a container) as a true superuser.** This keeps `BYPASSRLS`, but loses RDS's managed backups, point-in-time recovery, Multi-AZ failover and patching, which M12's recovery targets rely on.
- **Rewrite the system paths to set a company context per company,** with global lookup tables for cross-company questions. A much larger change across 91 functions, for the same isolation.
- **Aurora PostgreSQL.** Same `rds_superuser` model, same limit.

## Revisit when

- RDS allows the master user to grant `BYPASSRLS`. There's no need to switch back, but the policies could then be simplified.
- A system path needs less than every row of a table: give it a narrower policy then.
