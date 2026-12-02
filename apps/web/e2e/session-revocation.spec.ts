import { expect, test } from '@playwright/test';
import { SIGN_EVERYONE_OUT_IMPACT, SIGN_EVERYONE_OUT_LABEL } from '../lib/session-revocation';
import { ready, signIn, unique } from './helpers';
import { ok, PLATFORM_ADMIN } from './subscription-support';

/**
 * M12 plan 4.9: signing everyone out, for an incident. A platform admin asks with a reason, and the
 * request waits on the approvals screen for a second platform admin (or, with the seed's one
 * platform admin, for the cooling-off, OQ-29). This spec stops short of approving: approval ends
 * every session on the shared stack, other suites' included. What approving and self-confirming
 * do is proved by the API's integration tests. Which confirmation each path asks for, and the words
 * shown once it is done, are chosen by lib/approvals `decisionWords`, unit-tested in
 * lib/m12-session-revocation.test.ts; nothing tests the screens' buttons on those two paths.
 */
test.describe('AD-06 platform-wide session revocation', () => {
  test('a platform admin asks with a reason; the request shows its reason and what approving does, is never theirs to approve, and withdrawing it changes nothing', async ({
    page,
  }) => {
    await signIn(page, PLATFORM_ADMIN.email);

    // Nothing left over: an earlier run's open request by this admin is withdrawn first.
    const me = await ok<{ personId: string }>(await page.request.get('/api/v1/me'), 'read me');
    const earlier = await ok<{ id: string; status: string; initiatedBy: string }[]>(
      await page.request.get('/api/v1/platform/sessions/revocations'),
      'list the revocation requests',
    );
    for (const row of earlier.filter(
      (r) =>
        (r.status === 'pending' || r.status === 'cooling_off') && r.initiatedBy === me.personId,
    ))
      await ok(
        await page.request.post(`/api/v1/platform/sessions/revocations/${row.id}/cancel`),
        'withdraw an earlier request',
      );

    await page.goto('/platform/people');
    await ready(page, 'Sign everyone out');
    const card = page.getByTestId('sign-everyone-out');
    await card.getByRole('button', { name: 'Sign everyone out' }).click();

    // A reason is needed before anything is sent.
    const why = card.getByLabel('Why everyone must be signed out');
    await why.fill('too short');
    await card.getByRole('button', { name: 'Ask for approval' }).click();
    await expect(card.getByText(/at least 10 characters/)).toBeVisible();

    // The confirmation says plainly what approving it will do.
    const reason = `E2E incident drill ${unique()}: checking the request, never approving it`;
    await why.fill(reason);
    await card.getByRole('button', { name: 'Ask for approval' }).click();
    const confirm = card.getByRole('group', { name: 'Confirm: sign everyone out' });
    await expect(confirm.getByTestId('sign-everyone-out-impact')).toHaveText(
      SIGN_EVERYONE_OUT_IMPACT,
    );
    await confirm.getByRole('button', { name: 'Yes, ask for approval' }).click();
    await expect(card.getByText(/^Asked\. Nothing has changed yet/)).toBeVisible();
    await expect(card.getByText(/^You asked to sign everyone out/)).toBeVisible();

    // On the approvals screen: its reason and its impact, and no Approve for whoever asked.
    await card.getByRole('link', { name: 'Approvals' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Approvals');
    const item = page.getByTestId('approval').filter({ hasText: reason });
    await expect(item).toContainText(SIGN_EVERYONE_OUT_LABEL);
    await expect(
      item.getByTestId('approval-fact').filter({ hasText: 'Reason given' }),
    ).toContainText(reason);
    await expect(item).toContainText('Every session on the platform ends');
    await expect(item).toContainText(SIGN_EVERYONE_OUT_IMPACT);
    await expect(item.getByRole('button', { name: 'Approve' })).toHaveCount(0);
    await expect(
      item.getByText(/^(No other platform admin can approve this|Waiting for a second person)/),
    ).toBeVisible();

    // Withdrawn: closed as withdrawn, and this session still works.
    await item.getByRole('button', { name: 'Withdraw the request' }).click();
    await expect(page.getByText('Withdrew the request. Nothing changed.')).toBeVisible();
    await expect(page.getByTestId('approval').filter({ hasText: reason })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Closed' }).click();
    await expect(page.getByTestId('approval').filter({ hasText: reason })).toContainText(
      'Withdrawn by the person who asked',
    );
    await page.reload();
    await expect(page.getByTestId('shell-person')).toHaveText(PLATFORM_ADMIN.name);
  });
});
