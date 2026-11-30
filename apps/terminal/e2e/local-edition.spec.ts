import { expect, test } from './till';

/**
 * M7 — the production build, driven through the real Electron window.
 *
 * The suite's backend is started with no LUMORA_EDITION, so it runs as the production (local)
 * edition: no outbox drain, no cloud client, an offline licence. This holds the parts a shopkeeper
 * sees — the strip never says OFFLINE (there is no cloud to be offline from), and the licence
 * notice says the same thing the backend does.
 */
test.describe('local edition', () => {
  test('the strip says sales are saved here, never that the till is offline', async ({ till }) => {
    const strip = till.page
      .getByRole('status')
      .filter({ hasText: 'Every sale is saved on this computer' });
    await expect(strip).toBeVisible();
    await expect(strip).toContainText('LOCAL');
    await expect(till.page.getByText(/OFFLINE|syncing/)).toHaveCount(0);
  });

  test('the backend answers as the local edition, with no way to reach a cloud', async ({
    till,
  }) => {
    const answers = await till.page.evaluate(async () => {
      const sync = await (await fetch('/api/sync/status')).json();
      const setup = await (await fetch('/api/setup/status')).json();
      const cloudCheck = await fetch('/api/setup/cloud-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cloudUrl: 'https://example.invalid', token: 'lum_x' }),
      });
      const licence = await (await fetch('/api/licence')).json();
      return { sync, setup, cloudCheckStatus: cloudCheck.status, licence };
    });

    expect(answers.sync.edition).toBe('local');
    expect(answers.setup.edition).toBe('local');
    expect(answers.cloudCheckStatus).toBe(404);
    expect(answers.licence.edition).toBe('local');
    expect(answers.licence.machineCode).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/);
  });

  test('the licence notice matches what the backend says', async ({ till }) => {
    const licence = await till.page.evaluate(async () => (await fetch('/api/licence')).json());
    const expected: Record<string, RegExp | null> = {
      VALID: null,
      EXPIRING: /LICENCE ENDS/,
      GRACE: /LICENCE ENDED/,
      UNLICENSED: /NO LICENCE/,
      BLOCKED: /NEW SALES STOPPED/,
    };
    const shown = expected[licence.state as string];
    if (shown) {
      await expect(till.page.getByRole('status').filter({ hasText: shown })).toBeVisible();
    } else {
      await expect(till.page.getByText(/LICENCE|NO LICENCE/)).toHaveCount(0);
    }
  });
});
