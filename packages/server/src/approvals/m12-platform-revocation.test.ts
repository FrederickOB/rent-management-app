import type { Database } from '@rent/db';
import type { Actor } from '@rent/domain/policy';
import { describe, expect, it } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import type { ApprovalsService } from './approvals.service';
import {
  PLATFORM_SESSIONS_REVOKE_ALL,
  PlatformSessionRevocationService,
} from './platform-session-revocation';

const REASON = 'Incident 2026-11-19: session cookie key may have leaked';

/** A database whose every query answers with this person's name (the lookup is one select). */
const databaseNaming = (name: string | null) =>
  ({
    db: {
      transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({ execute: async () => ({ rows: name === null ? [] : [{ name }] }) }),
    },
  }) as unknown as Database;

function serviceWith(database: Database) {
  const asked: unknown[] = [];
  const approvals = {
    createPlatform: async (_actor: Actor | null, input: unknown) => {
      asked.push(input);
      return {} as never;
    },
  } as unknown as ApprovalsService;
  return {
    asked,
    service: new PlatformSessionRevocationService(approvals, {} as AuditService, database),
  };
}

const admin: Actor = {
  kind: 'platform_admin',
  personId: '0193a8b0-0000-7000-8000-000000000001',
  companyId: '0193a8b0-0000-7000-8000-000000000002',
  membershipId: '0193a8b0-0000-7000-8000-000000000003',
  authMethod: 'password_totp',
};

describe('AD-06 platform-wide session revocation: the request names who asked (review)', () => {
  it('puts the asking platform admin’s name in the payload, for the approver to check with them', async () => {
    const { service, asked } = serviceWith(databaseNaming('Efua Platform-Admin'));
    await service.start(admin, REASON);
    expect(asked).toEqual([
      {
        actionType: PLATFORM_SESSIONS_REVOKE_ALL,
        subjectType: 'platform',
        subjectId: 'all_sessions',
        payload: { reason: REASON, initiatedByName: 'Efua Platform-Admin' },
      },
    ]);
  });

  it('leaves the name empty without a person (the engine then refuses the actor)', async () => {
    const { service, asked } = serviceWith(databaseNaming(null));
    await service.start(admin, REASON);
    await service.start(null, REASON);
    expect(asked.map((a) => (a as { payload: unknown }).payload)).toEqual([
      { reason: REASON, initiatedByName: '' },
      { reason: REASON, initiatedByName: '' },
    ]);
  });
});
