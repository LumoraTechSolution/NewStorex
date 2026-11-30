// Which build of StoreX this is: 'local' (production) or 'hybrid' (test phase).
//
// ## Why
//
// Free hosting is not something to put under a paying shop (ROADMAP §E, 2026-11-19). So the
// production installer never talks to the internet — no outbox drain, no licence pull, no cloud
// backup, no update feed — and the cloud half lives on only in a separately built test installer.
//
// ## Where the answer comes from
//
// A packaged till reads `resources/runtime/edition.json`, written by `scripts/build-installer.mjs`
// at build time. **Only** that file: an environment variable on a shop PC must not be able to
// switch a production install onto the cloud. A development run (`pnpm dev`, the e2e suite) has no
// such file and reads LUMORA_EDITION instead.
//
// ## Fail closed
//
// Anything other than exactly "hybrid" is local — a missing file, a typo, unreadable JSON. The
// backend applies the same rule to the value this passes it (Edition.java); the two must agree.

const fs = require('node:fs');
const path = require('node:path');

/**
 * Pure, for tests.
 *
 * @param {{isPackaged: boolean, resourcesPath?: string, env?: Record<string, string|undefined>}} shell
 * @returns {'local' | 'hybrid'}
 */
function readEdition({ isPackaged, resourcesPath, env = process.env }) {
  let value;
  if (isPackaged) {
    try {
      const file = path.join(resourcesPath ?? '', 'runtime', 'edition.json');
      value = JSON.parse(fs.readFileSync(file, 'utf8')).edition;
    } catch {
      value = undefined;
    }
  } else {
    value = env.LUMORA_EDITION;
  }
  return typeof value === 'string' && value.toLowerCase() === 'hybrid' ? 'hybrid' : 'local';
}

function electronShell() {
  try {
    // Under plain Node (the unit tests) `require('electron')` is the path to the binary, a string,
    // and has no `app` — which reads as "not packaged", exactly right for a test.
    const { app } = require('electron');
    return { isPackaged: app?.isPackaged === true, resourcesPath: process.resourcesPath };
  } catch {
    return { isPackaged: false, resourcesPath: undefined };
  }
}

let cached;

/** This process's edition, worked out once. */
function edition() {
  if (!cached) cached = readEdition(electronShell());
  return cached;
}

const isHybrid = () => edition() === 'hybrid';
const isLocal = () => !isHybrid();

module.exports = { readEdition, edition, isHybrid, isLocal };
