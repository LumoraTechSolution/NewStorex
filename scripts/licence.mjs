#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool; stdout is its user interface */
/**
 * StoreX licence keys — the vendor's side (M7-08).
 *
 *   pnpm licence keygen                       once, ever: makes the signing key pair
 *   pnpm licence issue --machine ABCD-EF01-2345-6789 --shop "Jeewa Stores" --expires 2027-11-30
 *   pnpm licence issue --machine ... --shop ... --expires never --plan standard
 *   pnpm licence show STOREX1.xxxx.yyyy      decode a key (does not need the private key)
 *
 * How it works: the key is a small JSON payload signed with Ed25519. The till carries only the
 * PUBLIC half (services/backend/src/main/resources/licence/storex-licence-public.pem) and checks
 * the signature offline. Nobody can make a key without the PRIVATE half, which never enters the
 * repo — it lives in %USERPROFILE%\.storex\licence-private.pem.
 *
 * BACK THAT FILE UP. If it is lost, no new key can be issued for any till already in the field
 * until a build ships with a new public key.
 *
 * The format is mirrored in services/backend/.../licence/LicenceKey.java. Change one, change both.
 */
import { createPrivateKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const PREFIX = 'STOREX1';
const DEFAULT_DIR = join(homedir(), '.storex');
const MACHINE = /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/;

const [command, ...rest] = process.argv.slice(2);

try {
  if (command === 'keygen') keygen(rest);
  else if (command === 'issue') issue(rest);
  else if (command === 'show') show(rest);
  else usage();
} catch (error) {
  console.error(`\n  ${error.message}\n`);
  process.exit(1);
}

function keygen(argv) {
  const { values } = parseArgs({ args: argv, options: { out: { type: 'string' } } });
  const dir = values.out ?? DEFAULT_DIR;
  const privatePath = join(dir, 'licence-private.pem');
  const publicPath = join(dir, 'licence-public.pem');
  if (existsSync(privatePath)) {
    throw new Error(
      `${privatePath} already exists. Refusing to overwrite it: every till in the field trusts ` +
        'the key that is there now.',
    );
  }
  mkdirSync(dir, { recursive: true });
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  writeFileSync(privatePath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  writeFileSync(publicPath, publicKey.export({ type: 'spki', format: 'pem' }));
  console.log(`\n  Private key: ${privatePath}   <- back this up somewhere safe, never commit it`);
  console.log(`  Public key:  ${publicPath}`);
  console.log(
    '\n  Copy the public key to services/backend/src/main/resources/licence/storex-licence-public.pem\n',
  );
}

function issue(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      machine: { type: 'string' },
      shop: { type: 'string' },
      expires: { type: 'string' },
      plan: { type: 'string', default: 'standard' },
      key: { type: 'string', default: join(DEFAULT_DIR, 'licence-private.pem') },
    },
  });

  const machine = (values.machine ?? '').trim().toUpperCase();
  if (!MACHINE.test(machine)) {
    throw new Error('--machine must be the code the till shows, like ABCD-EF01-2345-6789');
  }
  const shop = (values.shop ?? '').trim();
  if (!shop) throw new Error('--shop is required: the shop name, shown on the till');
  const expiresAt = parseExpiry(values.expires);
  const plan = values.plan.trim().toLowerCase();

  const payload = {
    v: 1,
    id: randomBytes(6).toString('hex').toUpperCase(),
    shop,
    machine,
    plan,
    issuedAt: new Date().toISOString().slice(0, 10),
    expiresAt,
  };

  const privateKey = createPrivateKey(readFileSync(values.key));
  const body = `${PREFIX}.${b64url(Buffer.from(JSON.stringify(payload), 'utf8'))}`;
  const signature = sign(null, Buffer.from(body, 'ascii'), privateKey);
  const key = `${body}.${b64url(signature)}`;

  console.log(`\n  Licence ${payload.id} for "${shop}" on ${machine}`);
  console.log(
    `  Plan ${plan}, ${expiresAt ? `valid to the end of ${expiresAt}` : 'never expires'}\n`,
  );
  console.log(key);
  console.log();
}

function show(argv) {
  const key = (argv[0] ?? '').trim();
  const [prefix, body] = key.split('.');
  if (prefix !== PREFIX || !body) throw new Error('That is not a StoreX licence key');
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  console.log(JSON.stringify(payload, null, 2));
}

function parseExpiry(value) {
  if (!value) throw new Error('--expires is required: a date (YYYY-MM-DD) or "never"');
  if (value.trim().toLowerCase() === 'never') return null;
  const date = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    throw new Error(`--expires "${value}" is not a date like 2027-11-30, or "never"`);
  }
  if (new Date(`${date}T23:59:59Z`) < new Date()) {
    throw new Error(`--expires ${date} is already in the past`);
  }
  return date;
}

function b64url(buffer) {
  return Buffer.from(buffer).toString('base64url');
}

function usage() {
  console.log(`
  StoreX licence keys

    pnpm licence keygen [--out <dir>]
    pnpm licence issue --machine <code> --shop "<name>" --expires <YYYY-MM-DD|never> [--plan <name>]
    pnpm licence show <key>
`);
  process.exit(command ? 1 : 0);
}
