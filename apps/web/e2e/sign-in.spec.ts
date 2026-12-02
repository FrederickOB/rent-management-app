import { expect, test } from '@playwright/test';
import { enterCode, enterPassword, freshDemoCode, PEOPLE, signInFresh, wrongCode } from './helpers';

test.describe('AD-06 staff sign-in', () => {
  test('a password and the current TOTP code reach the app', async ({ page }) => {
    // A real sign-in, not the run's saved session (M12).
    await signInFresh(page, PEOPLE.accountant.email);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('shell-person')).toHaveText(PEOPLE.accountant.name);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      `Welcome, ${PEOPLE.accountant.name}`,
    );
  });

  test('a wrong TOTP code is refused', async ({ page }) => {
    await enterPassword(page, PEOPLE.accountant.email);
    await expect(page).toHaveURL(/\/sign-in\/verify$/);

    const refused = await enterCode(page, wrongCode);
    expect(refused.status()).toBe(401);
    await expect(
      page.getByRole('alert').filter({ hasText: 'That code is not right' }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in\/verify$/);
    await expect(page.getByTestId('app-header')).toHaveCount(0);

    // The right code still works, which also resets the account's failed-attempt count.
    // A code from a time step not used yet: each is accepted once per person (M12).
    const accepted = await enterCode(page, () => freshDemoCode(PEOPLE.accountant.email));
    expect(accepted.status()).toBe(200);
    await expect(page.getByTestId('shell-person')).toHaveText(PEOPLE.accountant.name);
  });
});
