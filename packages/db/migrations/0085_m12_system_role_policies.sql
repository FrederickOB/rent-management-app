-- M12 (ADR-016, amending ADR-002; founder, 2026-11-19): the system role without BYPASSRLS. Applied
-- as rent_owner, after 0084.
--
-- ADR-002's narrow SECURITY DEFINER functions are owned by rent_system. They reached every
-- company's rows because rent_system had BYPASSRLS. RDS can't give a role that attribute: its
-- master user isn't a superuser, and since PostgreSQL 16 only a role that has BYPASSRLS may create
-- or grant it. The bootstraps now make rent_system without it, in every environment. This
-- migration gives it the same reach through policies:
--
-- 1. Every table under row-level security gets `system_access`. It is a permissive policy for
--    rent_system that shows it every row and lets it write any row, as BYPASSRLS did.
-- 2. Every other policy, permissive or restrictive, applies only to the application side:
--    - rent_app, and its login roles, which inherit it;
--    - ledger_writer, which the posting service becomes with SET LOCAL ROLE;
--    - rent_owner, which owns the tables and is held to forced RLS.
--    These are the roles the policies applied to before, rent_system aside. So the application
--    and the owner see exactly what they saw, and rent_system meets none of these policies, as
--    before. Any other role meets no policy at all, so it sees nothing.
--
-- Why system_access tests current_user rather than `true`:
-- - A policy for a role also applies to every role that inherits it, and rent_owner inherits
--   rent_system. The bootstraps grant it so that migrations can hand functions over.
-- - With `true`, the owner would see and write every company's rows. So would every SECURITY
--   DEFINER function the owner owns, the audit triggers among them.
-- - current_user is rent_system only inside rent_system's own functions.
-- - Every view is a security invoker, so a policy is always checked for the current user.
--
-- Why the company policies move too, not only the restrictive ones:
-- - Applied to rent_system, the company policy would call app.current_company_id().
-- - For a platform admin, that calls app.support_access_allowed() (0058).
-- - That function runs as rent_system and reads company, under the same policy again, without end.
--
-- 0069's system_functions policy on webhook_inbox (TO rent_system, USING true) reached rent_owner
-- through the same inheritance; system_access replaces it.
--
-- New tables: app.enable_company_rls() now adds both kinds of policy. The other helpers name the
-- application side. A table that turns on RLS by hand calls app.apply_policy_roles() after its
-- policies. packages/db/src/rls.int.test.ts fails if any table under RLS lacks system_access, or
-- if any other policy applies beyond the application side.
--
-- Error codes: none new.

-- 1. The application side's policies, and the system role's --------------------------------------
-- Policies left for every role (PUBLIC) go to the application side; one already for named roles
-- is left as it is. A table under RLS gets system_access once. Safe to run again.
CREATE OR REPLACE FUNCTION app.apply_policy_roles(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_policy name;
BEGIN
  FOR v_policy IN
    SELECT p.polname FROM pg_catalog.pg_policy p WHERE p.polrelid = p_table AND p.polroles = '{0}'::oid[]
  LOOP
    EXECUTE format('ALTER POLICY %I ON %s TO rent_app, ledger_writer, rent_owner', v_policy, p_table);
  END LOOP;
  IF (SELECT c.relrowsecurity FROM pg_catalog.pg_class c WHERE c.oid = p_table) AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid = p_table AND p.polname = 'system_access') THEN
    EXECUTE format(
      'CREATE POLICY system_access ON %s TO rent_system USING (current_user = ''rent_system'') WITH CHECK (current_user = ''rent_system'')',
      p_table);
  END IF;
END $$;
--> statement-breakpoint

-- 2. The helpers, for tables made from now on ------------------------------------------------------
-- As in 0001, 0005, 0007 and 0031, with the roles named.

CREATE OR REPLACE FUNCTION app.enable_company_rls(p_table regclass, p_column text DEFAULT 'company_id') RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', p_table);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', p_table);
  EXECUTE format(
    'CREATE POLICY company_isolation ON %s TO rent_app, ledger_writer, rent_owner USING (%I = app.current_company_id()) WITH CHECK (%I = app.current_company_id())',
    p_table, p_column, p_column);
  PERFORM app.apply_policy_roles(p_table);
END $$;

CREATE OR REPLACE FUNCTION app.enable_property_scope(p_table regclass, p_column text DEFAULT 'property_id') RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format(
    'CREATE POLICY property_scope ON %s AS RESTRICTIVE TO rent_app, ledger_writer, rent_owner USING (app.in_property_scope(%I))',
    p_table, p_column);
END $$;

CREATE OR REPLACE FUNCTION app.enable_tenant_scope(p_table regclass, p_column text DEFAULT 'tenant_id') RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format(
    'CREATE POLICY tenant_scope ON %s AS RESTRICTIVE TO rent_app, ledger_writer, rent_owner USING (app.in_tenant_scope(%I))',
    p_table, p_column);
END $$;

CREATE OR REPLACE FUNCTION app.enable_staff_only(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format(
    'CREATE POLICY no_tenant_session ON %s AS RESTRICTIVE TO rent_app, ledger_writer, rent_owner USING (app.tenant_scope() IS NULL)',
    p_table);
END $$;

CREATE OR REPLACE FUNCTION app.enable_tenant_visibility(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format(
    'CREATE POLICY tenant_visible ON %1$s AS RESTRICTIVE TO rent_app, ledger_writer, rent_owner USING (EXISTS (SELECT 1 FROM tenant t WHERE t.company_id = %1$s.company_id AND t.id = %1$s.tenant_id))',
    p_table);
END $$;

CREATE OR REPLACE FUNCTION app.enable_lease_visibility(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format(
    'CREATE POLICY lease_visible ON %1$s AS RESTRICTIVE TO rent_app, ledger_writer, rent_owner USING (app.tenant_scope() IS NULL OR EXISTS (SELECT 1 FROM lease l WHERE l.company_id = %1$s.company_id AND l.id = %1$s.lease_id))',
    p_table);
END $$;

CREATE OR REPLACE FUNCTION app.enable_conversation_visibility(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format(
    'CREATE POLICY conversation_visible ON %1$s AS RESTRICTIVE TO rent_app, ledger_writer, rent_owner USING (EXISTS (SELECT 1 FROM conversation c WHERE c.company_id = %1$s.company_id AND c.id = %1$s.conversation_id))',
    p_table);
END $$;

REVOKE ALL ON FUNCTION app.apply_policy_roles(regclass), app.enable_company_rls(regclass, text),
  app.enable_property_scope(regclass, text), app.enable_tenant_scope(regclass, text),
  app.enable_staff_only(regclass), app.enable_tenant_visibility(regclass),
  app.enable_lease_visibility(regclass), app.enable_conversation_visibility(regclass) FROM PUBLIC;
--> statement-breakpoint

-- 3. Every policy there is now ---------------------------------------------------------------------
-- 0069's policy goes first, so that it never reaches the application side.
DROP POLICY IF EXISTS system_functions ON webhook_inbox;

SELECT app.apply_policy_roles(c.oid::regclass)
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND n.nspname NOT LIKE 'pg\_%'
  AND (c.relrowsecurity OR EXISTS (SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid = c.oid))
ORDER BY c.oid;
--> statement-breakpoint

-- 4. Nothing missed: the migration stops here otherwise --------------------------------------------
DO $$
DECLARE
  v_missing text;
  v_public text;
BEGIN
  SELECT string_agg(c.oid::regclass::text, ', ' ORDER BY c.oid::regclass::text) INTO v_missing
  FROM pg_catalog.pg_class c
  WHERE c.relrowsecurity AND NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'system_access');
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'tables under RLS without system_access: %', v_missing;
  END IF;
  SELECT string_agg(p.polname || ' on ' || p.polrelid::regclass::text, ', ' ORDER BY p.polrelid::regclass::text, p.polname) INTO v_public
  FROM pg_catalog.pg_policy p WHERE p.polroles = '{0}'::oid[];
  IF v_public IS NOT NULL THEN
    RAISE EXCEPTION 'policies still for every role: %', v_public;
  END IF;
END $$;
