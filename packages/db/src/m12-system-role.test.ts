import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROLE_ATTRIBUTES, ROLE_NAMES } from './bootstrap';

/**
 * ADR-016 (amending ADR-002): rent_system has no BYPASSRLS in any environment, since the RDS master
 * can't grant it. It reaches every company's rows through each table's system_access policy, and
 * every other policy names the application side (migration 0085). These checks need no database;
 * packages/db/src/rls.int.test.ts and m12-system-role.int.test.ts check the catalog and behaviour.
 */
const migrations = path.resolve(import.meta.dirname, '../migrations');
const withoutComments = (sql: string) => sql.replace(/--[^\n]*/g, '');
/** Every BYPASSRLS that is not NOBYPASSRLS. */
const bypass = (text: string) =>
  [...text.matchAll(/(\w*)bypassrls/gi)].filter((m) => m[1]!.toLowerCase() !== 'no');

describe('ADR-016 no role is made with BYPASSRLS', () => {
  it('makes rent_system, and every other role, without it in the deployed bootstrap', () => {
    expect(ROLE_NAMES.system).toBe('rent_system');
    for (const [role, attributes] of Object.entries(ROLE_ATTRIBUTES)) {
      expect(attributes.split(' '), role).toContain('nobypassrls');
      expect(bypass(attributes), role).toEqual([]);
    }
  });

  it('makes rent_system without it locally and in CI, and takes it from a cluster made before', () => {
    const sql = withoutComments(
      readFileSync(path.resolve(import.meta.dirname, '../sql/bootstrap.sql'), 'utf8'),
    );
    expect(sql).toMatch(/CREATE ROLE rent_system NOLOGIN NOBYPASSRLS;/);
    expect(sql).toMatch(/ALTER ROLE rent_system NOBYPASSRLS;/);
    expect(bypass(sql)).toEqual([]);
  });
});

describe('ADR-016 every policy a migration makes from 0085 on names its roles', () => {
  it('has no CREATE POLICY for every role (PUBLIC)', () => {
    const files = readdirSync(migrations).filter(
      (file) => /^\d{4}_.+\.sql$/.test(file) && Number(file.slice(0, 4)) >= 85,
    );
    expect(files).toContain('0085_m12_system_role_policies.sql');
    for (const file of files) {
      const sql = withoutComments(readFileSync(path.join(migrations, file), 'utf8'));
      const policies = [...sql.matchAll(/CREATE POLICY[\s\S]*?(?:USING|WITH CHECK)/gi)];
      for (const [statement] of policies) expect(statement, file).toMatch(/\sTO\s/i);
      // A policy made without the helpers needs app.apply_policy_roles for system_access.
      if (/ENABLE ROW LEVEL SECURITY/i.test(sql) && file !== '0085_m12_system_role_policies.sql')
        expect(sql, file).toMatch(/app\.apply_policy_roles\(/);
    }
  });

  it('gives system_access to rent_system only, through current_user, and moves PUBLIC policies to the application side', () => {
    const sql = withoutComments(
      readFileSync(path.join(migrations, '0085_m12_system_role_policies.sql'), 'utf8'),
    );
    expect(sql).toContain(
      "'CREATE POLICY system_access ON %s TO rent_system USING (current_user = ''rent_system'') WITH CHECK (current_user = ''rent_system'')'",
    );
    expect(sql).toContain(
      "format('ALTER POLICY %I ON %s TO rent_app, ledger_writer, rent_owner', v_policy, p_table)",
    );
    // 0069's policy for rent_system with USING (true) is dropped before the others move.
    expect(sql.indexOf('DROP POLICY IF EXISTS system_functions ON webhook_inbox')).toBeGreaterThan(
      0,
    );
    expect(sql.indexOf('DROP POLICY IF EXISTS system_functions ON webhook_inbox')).toBeLessThan(
      sql.indexOf('SELECT app.apply_policy_roles(c.oid::regclass)'),
    );
  });
});
