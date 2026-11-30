import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * The production (local) build never reaches the cloud, whatever is lying around on the PC.
 *
 * Set before anything imports runtimeConfig.cjs, which resolves paths once at load. The pilot
 * tills were activated by hand with `setx /M LUMORA_CLOUD_TOKEN`, so a stale machine-level
 * credential is the realistic case this file defends against, not a contrived one.
 */
const APP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'storex-edition-'));
const REAL = {
  LOCALAPPDATA: process.env.LOCALAPPDATA,
  LUMORA_EDITION: process.env.LUMORA_EDITION,
  LUMORA_CLOUD_TOKEN: process.env.LUMORA_CLOUD_TOKEN,
  LUMORA_CLOUD_URL: process.env.LUMORA_CLOUD_URL,
};
process.env.LOCALAPPDATA = APP_DATA;
delete process.env.LUMORA_EDITION;
process.env.LUMORA_CLOUD_TOKEN = 'lum_left-over-from-the-pilot';
process.env.LUMORA_CLOUD_URL = 'https://storex-cloud.onrender.com';

afterAll(() => {
  for (const [key, value] of Object.entries(REAL)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(APP_DATA, { recursive: true, force: true });
});

describe('readEdition', () => {
  it('reads only the file a packaged build carries, and ignores the environment there', async () => {
    const { readEdition } = await import('./services/edition.cjs');
    const resources = fs.mkdtempSync(path.join(os.tmpdir(), 'storex-res-'));
    fs.mkdirSync(path.join(resources, 'runtime'));
    const file = path.join(resources, 'runtime', 'edition.json');

    fs.writeFileSync(file, JSON.stringify({ edition: 'hybrid' }));
    expect(readEdition({ isPackaged: true, resourcesPath: resources, env: {} })).toBe('hybrid');

    fs.writeFileSync(file, JSON.stringify({ edition: 'local' }));
    expect(
      readEdition({
        isPackaged: true,
        resourcesPath: resources,
        env: { LUMORA_EDITION: 'hybrid' },
      }),
    ).toBe('local');

    fs.writeFileSync(file, '{not json');
    expect(readEdition({ isPackaged: true, resourcesPath: resources, env: {} })).toBe('local');

    fs.rmSync(file);
    expect(readEdition({ isPackaged: true, resourcesPath: resources, env: {} })).toBe('local');
    fs.rmSync(resources, { recursive: true, force: true });
  });

  it('is local for anything but exactly "hybrid" in development', async () => {
    const { readEdition } = await import('./services/edition.cjs');
    const dev = (value) => readEdition({ isPackaged: false, env: { LUMORA_EDITION: value } });
    expect(dev('hybrid')).toBe('hybrid');
    expect(dev('HYBRID')).toBe('hybrid');
    expect(dev(undefined)).toBe('local');
    expect(dev('')).toBe('local');
    expect(dev('hybird')).toBe('local');
    expect(dev('cloud')).toBe('local');
  });
});

describe('the local edition', () => {
  it('presents no cloud credential, even with one saved and one in the environment', async () => {
    const { cloudCredential } = await import('./services/runtimeConfig.cjs');
    expect(
      cloudCredential({ cloudToken: 'lum_saved-by-wizard', cloudUrl: 'https://example.com' }),
    ).toEqual({ url: null, token: null });
  });

  it('keeps its data in the production folder', async () => {
    const { paths } = await import('./services/runtimeConfig.cjs');
    expect(paths.root).toBe(path.join(APP_DATA, 'StoreX'));
  });

  it('never uploads a backup', async () => {
    const { uploadToCloud } = await import('./services/backup.cjs');
    const file = path.join(APP_DATA, 'fake.dump');
    fs.writeFileSync(file, 'not really a dump');
    expect(
      await uploadToCloud(
        { cloudToken: 'lum_x', cloudUrl: 'https://example.com' },
        file,
        'fake.dump',
      ),
    ).toBe('local-edition');
  });

  it('never starts the update check', async () => {
    const { startSchedule } = await import('./services/updater.cjs');
    expect(startSchedule({ isPackaged: true, resourcesPath: APP_DATA }, () => {})).toBeNull();
  });
});
