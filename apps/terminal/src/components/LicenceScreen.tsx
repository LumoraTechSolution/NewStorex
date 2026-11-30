'use client';

import { useState } from 'react';

import type { BackOffice } from '@/lib/useBackOffice';
import {
  checkLicenceKey,
  formatDay,
  useLicence,
  type Licence,
  type LicenceDetails,
  type LicenceState,
} from '@/lib/useLicence';

/**
 * Back office → Licence (M7-08): where the owner sees how long the licence has left and pastes in
 * a renewal.
 *
 * Anyone in the back office can read it — a manager should be able to tell the owner "the licence
 * runs out on the 30th". Entering a key needs MANAGE_LICENCE, which only the owner holds, and the
 * endpoint checks that again.
 *
 * The key is checked before it is saved and the screen says what it contains, so an owner who
 * pastes last year's key, or the key for the other till, sees which one it is instead of a bare
 * "invalid".
 */
export function LicenceScreen({ office }: { office: BackOffice }) {
  const { licence, refresh } = useLicence();
  const [key, setKey] = useState('');
  const [checked, setChecked] = useState<LicenceDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const mayChange = office.can('MANAGE_LICENCE');

  async function check() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      setChecked(await checkLicenceKey(key.trim()));
    } catch (e) {
      setChecked(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function install() {
    setBusy(true);
    setError(null);
    try {
      await office.request('/api/licence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: key.trim() }),
      });
      setKey('');
      setChecked(null);
      setSaved(true);
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!licence) {
    return <p className="text-ink-3 text-sm">Reading the licence…</p>;
  }

  if (licence.edition === 'hybrid') {
    return (
      <section className="flex max-w-2xl flex-col gap-2">
        <h2 className="text-ink text-lg font-semibold">Licence</h2>
        <p className="text-ink-3 text-sm">
          This is the test build. It is licensed through the cloud, not with a key.
        </p>
      </section>
    );
  }

  return (
    <section className="flex max-w-2xl flex-col gap-6">
      <header>
        <h2 className="text-ink text-lg font-semibold">Licence</h2>
        <p className="text-ink-3 text-sm">{summary(licence)}</p>
      </header>

      <dl className="border-hair bg-surface grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 rounded-lg border p-4 text-sm">
        <dt className="text-ink-3">Status</dt>
        <dd className={`font-semibold ${tone(licence.state)}`}>{label(licence.state)}</dd>
        <dt className="text-ink-3">Licensed to</dt>
        <dd className="text-ink">{licence.shop ?? '—'}</dd>
        <dt className="text-ink-3">Plan</dt>
        <dd className="text-ink">{licence.plan ?? '—'}</dd>
        <dt className="text-ink-3">Valid to</dt>
        <dd className="text-ink">
          {licence.licenceId
            ? licence.expiresAt
              ? formatDay(licence.expiresAt)
              : 'No end date'
            : '—'}
        </dd>
        {licence.salesStopOn && licence.state !== 'VALID' ? (
          <>
            <dt className="text-ink-3">New sales stop</dt>
            <dd className="text-ink">{formatDay(licence.salesStopOn)}</dd>
          </>
        ) : null}
        <dt className="text-ink-3">Key</dt>
        <dd className="text-ink font-mono">{licence.licenceId ?? '—'}</dd>
        <dt className="text-ink-3">This computer&rsquo;s code</dt>
        <dd className="text-ink font-mono text-base tracking-wider">
          {licence.machineCode ?? '—'}
        </dd>
      </dl>

      {mayChange ? (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-ink-2 text-sm">New licence key</span>
            <input
              value={key}
              onChange={(event) => {
                setKey(event.target.value);
                setChecked(null);
                setError(null);
                setSaved(false);
              }}
              placeholder="STOREX1…"
              className="border-hair bg-surface text-ink min-h-touch focus:border-accent rounded-lg border px-4 font-mono text-sm outline-none"
            />
            <span className="text-ink-3 text-xs">
              Send this computer&rsquo;s code to Lumora Tech for a key, then paste all of it here.
            </span>
          </label>

          {checked ? (
            <p className="text-ink text-sm">
              Key {checked.licenceId} for <strong>{checked.shop}</strong>, plan {checked.plan},{' '}
              {checked.expiresAt ? `valid to ${formatDay(checked.expiresAt)}` : 'with no end date'}.
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="border-danger text-danger border-l-2 px-3 py-2 text-sm">
              {error}
            </p>
          ) : null}
          {saved ? <p className="text-ok text-sm">Saved. The new licence is in use now.</p> : null}

          <div className="flex gap-3">
            {checked ? (
              <button
                type="button"
                onClick={() => void install()}
                disabled={busy}
                className="bg-accent text-on-accent min-h-touch rounded px-4 font-semibold disabled:opacity-50"
              >
                {busy ? 'Saving…' : 'Use this key'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void check()}
                disabled={busy || !key.trim()}
                className="border-hair text-ink min-h-touch rounded border px-4 disabled:opacity-50"
              >
                {busy ? 'Checking…' : 'Check key'}
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="text-ink-3 text-sm">Only the owner can enter a new licence key.</p>
      )}
    </section>
  );
}

function label(state: LicenceState): string {
  switch (state) {
    case 'VALID':
      return 'Licensed';
    case 'EXPIRING':
      return 'Ending soon';
    case 'GRACE':
      return 'Ended — in grace period';
    case 'UNLICENSED':
      return 'No licence';
    case 'BLOCKED':
      return 'Run out — new sales stopped';
    default:
      return 'Not needed';
  }
}

function tone(state: LicenceState): string {
  if (state === 'VALID') return 'text-ok';
  if (state === 'EXPIRING') return 'text-pending';
  return 'text-danger';
}

function summary(licence: Licence): string {
  switch (licence.state) {
    case 'VALID':
      return 'Everything is in order.';
    case 'EXPIRING':
      return 'The licence ends soon. Selling is unaffected until then.';
    case 'GRACE':
      return 'The licence has ended. Selling still works for a short grace period.';
    case 'UNLICENSED':
      return licence.problem ?? 'This till has no licence key yet.';
    case 'BLOCKED':
      return 'New sales are stopped. Refunds, shifts, reports and backups still work.';
    default:
      return '';
  }
}
