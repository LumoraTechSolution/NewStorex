#!/usr/bin/env node
/* eslint-disable no-console -- a command-line script; stdout is its user interface */
/**
 * Assembles everything the installer ships, then builds it (M5-01, M5-02).
 *
 *   pnpm dist            → StoreX-Setup-<version>.exe              production, local only
 *   pnpm dist:hybrid     → StoreX-Hybrid-Test-Setup-<version>.exe  test phase, syncs to the cloud
 *
 * ## Two editions (ROADMAP §E, 2026-11-19)
 *
 * Free hosting is not something to put under a paying shop, so the production installer never
 * talks to the internet and the cloud half ships only in a separately named test build. The
 * edition is decided **here, at build time**, and written to `runtime/edition.json`; the packaged
 * till reads only that file (electron/services/edition.cjs), so nothing on a shop PC can switch a
 * production install onto the cloud.
 *
 * The hybrid build also gets its own app id, product name and data folder, so it never upgrades
 * over a production install and never opens a production shop's database.
 *
 * Neither edition needs LUMORA_UPDATE_URL any more. The local build has no update feed at all;
 * the hybrid build gets one only when the variable is set.
 *
 * Runs, in order:
 *
 *   1. the backend jar            (mvnw package)
 *   2. the terminal's web build   (next build → .next/standalone)
 *   3. staging into runtime/      (jre and pgsql come from `pnpm stage:runtime`)
 *   4. electron-builder           → apps/terminal/dist/StoreX-Setup-<version>.exe
 *
 * ## Why the web output is re-assembled here rather than pointed at
 *
 * `output: 'standalone'` produces a tree that is *almost* runnable and deliberately
 * incomplete: Next omits `.next/static` and `public` from it, because in its intended
 * deployment those are served by a CDN. Nothing serves them on a shop PC, so they are copied
 * in. This is documented Next behaviour, not a workaround.
 *
 * The second surprise is the shape. In a monorepo the entry point is
 * `.next/standalone/apps/terminal/server.js`, not `.next/standalone/server.js`, and the only
 * node_modules in the tree sits beside `apps/` — `server.js` has none of its own and relies
 * on Node resolving upward to it. So `runtime/web` is a copy of the whole standalone tree,
 * nesting intact. Flattening it to put server.js at the top is the obvious tidy-up and
 * breaks every require at runtime.
 */

import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const terminal = join(repo, 'apps', 'terminal');
const runtime = join(repo, 'runtime');

/** `--edition=local|hybrid`, default local. Anything else is a mistake worth stopping for. */
function editionArg() {
  const flag = process.argv.slice(2).find((arg) => arg.startsWith('--edition='));
  const value = flag ? flag.slice('--edition='.length).toLowerCase() : 'local';
  if (value !== 'local' && value !== 'hybrid') {
    throw new Error(`--edition must be local or hybrid, not "${value}"`);
  }
  return value;
}

/**
 * The electron-builder config for one edition, written beside the staged runtime.
 *
 * Derived from the `build` block in apps/terminal/package.json rather than kept as two files, so
 * the two editions cannot drift on anything but what this function changes on purpose.
 */
function builderConfig(edition) {
  const base = JSON.parse(readFileSync(join(terminal, 'package.json'), 'utf8')).build;
  const config = structuredClone(base);

  if (edition === 'hybrid') {
    config.appId = `${base.appId}.hybrid`;
    config.productName = 'StoreX Hybrid (Test)';
    config.win.artifactName = 'StoreX-Hybrid-Test-Setup-${version}.${ext}';
    config.nsis.artifactName = 'StoreX-Hybrid-Test-Setup-${version}.${ext}';
    config.nsis.shortcutName = 'StoreX Hybrid (Test)';
  }

  // The update feed. The local edition contacts nothing, so it has none. The hybrid one keeps it
  // only when a feed actually exists — a placeholder URL would be baked into app-update.yml.
  if (edition === 'local' || !process.env.LUMORA_UPDATE_URL) {
    delete config.publish;
  }

  const file = join(runtime, `electron-builder.${edition}.json`);
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  return file;
}

function stageEdition(edition) {
  // Read by the packaged till and by nothing else. See electron/services/edition.cjs.
  writeFileSync(join(runtime, 'edition.json'), `${JSON.stringify({ edition })}\n`);
  console.log(`edition staged: ${edition}`);
}

/**
 * Runs one build step, inheriting stdio so its output is this script’s output.
 *
 * `shell` is opt-in and used only where it is genuinely required — `pnpm` and `mvnw.cmd`
 * are batch scripts Windows cannot execute directly. Every argument passed through here is
 * a literal in this file or a path this script built under the repo (the per-edition
 * electron-builder config, quoted), never caller input — the hazard Node’s DEP0190 warns
 * about when a shell is combined with an argument array. `--edition` is validated against
 * two literals before anything derived from it reaches a command.
 */
function run(command, args, cwd, { shell = false } = {}) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell });
  if (result.status !== 0) {
    throw new Error(`${command} exited ${result.status}`);
  }
}

function requireStaged() {
  const missing = ['jre/bin/java.exe', 'pgsql/bin/postgres.exe'].filter(
    (relative) => !existsSync(join(runtime, relative)),
  );
  if (missing.length > 0) {
    throw new Error(
      `runtime/ is not staged (missing ${missing.join(', ')}). Run \`pnpm stage:runtime\` first.`,
    );
  }
}

function buildBackend() {
  const backend = join(repo, 'services', 'backend');
  // An absolute path, not the bare name: the wrapper lives in the module directory and is
  // not on PATH (CLAUDE.md — there is no `mvn` on this machine either, which is the point
  // of the wrapper). `shell: true` on Windows would otherwise resolve it against PATH only.
  const wrapper = join(backend, process.platform === 'win32' ? 'mvnw.cmd' : 'mvnw');
  run(`"${wrapper}"`, ['-B', '-DskipTests', 'package'], backend, { shell: true });

  const target = join(backend, 'target');
  const jar = join(target, 'lumora-backend-0.0.1-SNAPSHOT.jar');
  if (!existsSync(jar)) {
    throw new Error(`Expected the backend jar at ${jar}`);
  }
  const into = join(runtime, 'backend');
  mkdirSync(into, { recursive: true });
  // Renamed on the way in: the launcher looks for a stable name, so a version bump in the
  // pom does not silently produce an installer whose launcher cannot find its own backend.
  cpSync(jar, join(into, 'lumora-backend.jar'));
  console.log('backend jar staged');
}

function buildWeb() {
  run('pnpm', ['--filter', '@lumora/terminal', 'build'], repo, { shell: true });

  const next = join(terminal, '.next');
  const standalone = join(next, 'standalone');
  const inner = join(standalone, 'apps', 'terminal');
  if (!existsSync(join(inner, 'server.js'))) {
    throw new Error(`Expected the standalone server at ${join(inner, 'server.js')}`);
  }

  // Next leaves these out of the standalone tree on purpose — see the header.
  cpSync(join(next, 'static'), join(inner, '.next', 'static'), { recursive: true });
  const publicDir = join(terminal, 'public');
  if (existsSync(publicDir)) {
    cpSync(publicDir, join(inner, 'public'), { recursive: true });
  }

  // Copied whole, with the `apps/terminal/` nesting intact. `server.js` has no bundled
  // node_modules of its own and relies on Node walking *up* the tree to the one beside
  // `apps/` — so flattening the directory, which is the obvious tidy-up, breaks every
  // require at runtime. The launcher therefore points at
  // `runtime/web/apps/terminal/server.js` rather than at `runtime/web/server.js`.
  const into = join(runtime, 'web');
  rmSync(into, { recursive: true, force: true });
  cpSync(standalone, into, { recursive: true });
  console.log('web build staged');
}

/**
 * Why a Windows-only build can fail on macOS symlinks (2026-11-30).
 *
 * electron-builder unpacks its `winCodeSign` toolset before building an NSIS target, signed or
 * not. That archive contains the macOS `libcrypto`/`libssl` **symlinks**, and creating a symlink
 * on Windows needs a privilege a normal account does not hold, so 7-Zip fails, electron-builder
 * retries the download three times, and the sixty lines it prints never say "privilege". The only
 * tools needed here are under `windows-10/`, so unpacking everything except `darwin/` once is
 * enough and the cache then persists.
 *
 * This reports it rather than fixing it: writing into the user's cache directory is not a build
 * script's business, and turning on Developer Mode is the fix that helps every other tool too.
 */
function winCodeSignHint() {
  const cache = join(homedir(), 'AppData', 'Local', 'electron-builder', 'Cache', 'winCodeSign');
  if (!existsSync(cache)) return null;
  const entries = readdirSync(cache);
  // Numeric directories are half-finished attempts; a finished unpack is `winCodeSign-<version>`.
  // Attempts with no finished directory beside them is the fingerprint of this failure.
  if (entries.some((name) => name.startsWith('winCodeSign-'))) return null;
  const attempts = entries.filter((name) => /^[0-9]+$/.test(name));
  if (attempts.length === 0) return null;
  const archive = entries.find((name) => /^[0-9]+\.7z$/.test(name));
  const sevenZip = join('node_modules', '7zip-bin', 'win', 'x64', '7za.exe');
  return [
    '',
    'That looks like the winCodeSign symlink failure rather than a problem with the code:',
    `  ${cache}`,
    'holds unpacked attempts and no winCodeSign-<version> directory. Unpacking the archive',
    'without the macOS symlinks, once, settles it:',
    '',
    `  & "${sevenZip}" x "${join(cache, archive ?? '<the .7z in that folder>')}" ` +
      `"-o${join(cache, 'winCodeSign-2.6.0')}" -x!darwin -y`,
    '',
    'then delete the numeric leftovers there and run this again. Windows Developer Mode fixes the',
    'underlying privilege for every tool, not only this one.',
  ].join('\n');
}

try {
  const edition = editionArg();
  requireStaged();
  buildBackend();
  buildWeb();
  stageEdition(edition);
  const config = builderConfig(edition);
  run(
    'pnpm',
    ['exec', 'electron-builder', '--config', `"${config}"`, '--win', '--x64', '--publish', 'never'],
    terminal,
    { shell: true },
  );
  console.log(`\n${edition} installer written to apps/terminal/dist/`);
} catch (error) {
  console.error(`\nBuild failed: ${error.message}`);
  const hint = winCodeSignHint();
  if (hint) console.error(hint);
  process.exit(1);
}
