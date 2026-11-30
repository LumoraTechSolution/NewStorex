'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * The till's offline licence (M7-08), as `GET /api/licence` reports it.
 *
 * Production StoreX (the local edition) is licensed by a key the vendor signs and the shop pastes
 * in — there is no cloud to ask. The hybrid test build answers `NOT_REQUIRED` and keeps M4-09's
 * cloud entitlement instead.
 */
export type LicenceState =
  'NOT_REQUIRED' | 'VALID' | 'EXPIRING' | 'GRACE' | 'UNLICENSED' | 'BLOCKED';

export type Edition = 'local' | 'hybrid';

export interface Licence {
  edition: Edition;
  state: LicenceState;
  /** False only in BLOCKED. Refunds, shifts, reports and the back office never stop. */
  canSell: boolean;
  /** What the shop reads out to get a key: XXXX-XXXX-XXXX-XXXX. Null in the hybrid build. */
  machineCode: string | null;
  licenceId: string | null;
  shop: string | null;
  plan: string | null;
  /** The last day the key is current (YYYY-MM-DD); null for never, or with no key. */
  expiresAt: string | null;
  /** The first day new sales stop if nothing changes; null when that never happens. */
  salesStopOn: string | null;
  problem: string | null;
}

/** What `POST /api/licence/check` says a key contains, before it is saved. */
export interface LicenceDetails {
  licenceId: string;
  shop: string;
  plan: string;
  expiresAt: string | null;
  machine: string;
}

export function useLicence(pollMs = 60_000) {
  const [licence, setLicence] = useState<Licence | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch('/api/licence', { cache: 'no-store' });
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as Licence;
        if (!cancelled) setLicence(body);
      } catch {
        // The status strip already reports an unreachable backend. Keep the last answer.
      }
    };
    void load();
    const timer = setInterval(() => void load(), pollMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pollMs, tick]);

  const refresh = useCallback(() => setTick((n) => n + 1), []);
  return { licence, refresh };
}

/**
 * Asks the till what a key says, without saving it. Throws the backend's own sentence when the key
 * would be refused — a different PC, a changed key, already expired — because those sentences say
 * what to do next and a generic "invalid key" does not.
 */
export async function checkLicenceKey(key: string): Promise<LicenceDetails> {
  const response = await fetch('/api/licence/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { detail?: string };
    throw new Error(body.detail ?? `The key could not be checked (HTTP ${response.status})`);
  }
  return (await response.json()) as LicenceDetails;
}

/** Day, month, year — the same reading order as the rest of the till. */
export function formatDay(isoDate: string | null): string {
  if (!isoDate) return '';
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Whole days from today to a YYYY-MM-DD date, in the till's own time zone. */
export function daysUntil(isoDate: string, now = new Date()): number {
  const target = new Date(`${isoDate}T00:00:00`);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}
