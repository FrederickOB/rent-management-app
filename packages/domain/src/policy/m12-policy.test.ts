import { describe, expect, it } from 'vitest';
import { STAFF_ROLES } from './roles';
import { can, type Actor } from './policy';

describe('AD-06 platform-wide session revocation (M12; M11 section 11)', () => {
  it('is a platform admin’s action only: no company role and no tenant has it', () => {
    const platform: Actor = {
      kind: 'platform_admin',
      personId: 'p-pa',
      companyId: 'c-platform',
      membershipId: 'm-pa',
      authMethod: 'password_totp',
    };
    expect(can(platform, 'platform.sessions.revoke_all').allowed).toBe(true);
    for (const companyKind of ['agency', 'landlord'] as const)
      for (const role of STAFF_ROLES)
        expect(
          can(
            {
              kind: 'staff',
              personId: 'p-s',
              companyId: 'c1',
              companyKind,
              membershipId: 'm-s',
              role,
              nominatedApprover: true,
              scope: {},
              authMethod: role === 'caretaker' ? 'phone_otp' : 'password_totp',
            },
            'platform.sessions.revoke_all',
          ).allowed,
          `${companyKind} ${role}`,
        ).toBe(false);
    expect(
      can(
        { kind: 'tenant', personId: 'p-t', authMethod: 'phone_otp' },
        'platform.sessions.revoke_all',
      ).allowed,
    ).toBe(false);
  });
});
