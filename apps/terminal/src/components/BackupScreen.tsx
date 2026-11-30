'use client';

import { useState } from 'react';

import type { BackOffice } from '@/lib/useBackOffice';
import { useBackupMirror } from '@/lib/useBackupMirror';

/**
 * Back office → Backups (M7-09): where the owner picks the USB stick or second drive that every
 * backup is also copied to, and checks the newest copy actually got there.
 *
 * Choosing the folder is the owner's (shown to MANAGE_LICENCE, the owner-only permission that
 * already guards the till's other machine-level setting). Anyone in the back office can see the
 * status and press "Copy now" after plugging the stick in.
 */
export function BackupScreen({ office }: { office: BackOffice }) {
  const { status, act } = useBackupMirror();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: 'chooseMirror' | 'copyNow') {
    setBusy(true);
    setError(null);
    try {
      await act(action);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (typeof window !== 'undefined' && !window.lumora?.backup) {
    return (
      <section className="flex max-w-2xl flex-col gap-2">
        <h2 className="text-ink text-lg font-semibold">Backups</h2>
        <p className="text-ink-3 text-sm">Backups run only in the installed StoreX app.</p>
      </section>
    );
  }

  if (!status) {
    return <p className="text-ink-3 text-sm">Reading the backup settings…</p>;
  }

  const verdict = {
    'not-set': { text: 'No backup drive chosen', tone: 'text-danger' },
    ok: { text: 'Up to date', tone: 'text-ok' },
    waiting: { text: 'Waiting for the first copy', tone: 'text-pending' },
    stale: { text: 'Out of date', tone: 'text-danger' },
  }[status.state];

  return (
    <section className="flex max-w-2xl flex-col gap-6">
      <header>
        <h2 className="text-ink text-lg font-semibold">Backups</h2>
        <p className="text-ink-3 text-sm">
          StoreX backs up twice a day to this computer, and copies each backup to the drive you
          choose here. If this computer&rsquo;s disk fails, that drive is the copy that survives.
        </p>
      </header>

      <dl className="border-hair bg-surface grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 rounded-lg border p-4 text-sm">
        <dt className="text-ink-3">Backup drive</dt>
        <dd className={`font-semibold ${verdict.tone}`}>{verdict.text}</dd>
        <dt className="text-ink-3">Drive folder</dt>
        <dd className="text-ink break-all font-mono">{status.dir ?? '—'}</dd>
        <dt className="text-ink-3">Last copied</dt>
        <dd className="text-ink">
          {status.lastCopiedAt ? new Date(status.lastCopiedAt).toLocaleString('en-GB') : 'Never'}
        </dd>
        <dt className="text-ink-3">On this computer</dt>
        <dd className="text-ink break-all font-mono">{status.localDir}</dd>
      </dl>

      {status.sameDriveAsData ? (
        <p className="border-pending text-pending border-l-2 px-3 py-2 text-sm">
          That folder is on the same drive as StoreX itself, so it will not survive that drive
          failing. A USB drive or a second disk is safer.
        </p>
      ) : null}
      {status.lastError ? (
        <p role="alert" className="border-danger text-danger border-l-2 px-3 py-2 text-sm">
          {status.lastError}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="border-danger text-danger border-l-2 px-3 py-2 text-sm">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {office.can('MANAGE_LICENCE') ? (
          <button
            type="button"
            onClick={() => void run('chooseMirror')}
            disabled={busy}
            className="bg-accent text-on-accent min-h-touch rounded px-4 font-semibold disabled:opacity-50"
          >
            {status.dir ? 'Choose a different drive' : 'Choose backup drive'}
          </button>
        ) : null}
        {status.dir ? (
          <button
            type="button"
            onClick={() => void run('copyNow')}
            disabled={busy}
            className="border-hair text-ink min-h-touch rounded border px-4 disabled:opacity-50"
          >
            {busy ? 'Copying…' : 'Copy now'}
          </button>
        ) : null}
      </div>
      {!office.can('MANAGE_LICENCE') ? (
        <p className="text-ink-3 text-sm">Only the owner can choose the backup drive.</p>
      ) : null}
    </section>
  );
}
