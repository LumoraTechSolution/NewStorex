'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * The second-drive backup copy (M7-09), read from the Electron main process.
 *
 * Null outside the desktop shell (a plain browser tab during development), where there is no
 * backup at all and nothing to warn about.
 */
export function useBackupMirror(pollMs = 5 * 60_000) {
  const [status, setStatus] = useState<BackupMirrorStatus | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.lumora?.backup;
    if (!bridge) return;
    let cancelled = false;
    const load = () =>
      bridge
        .status()
        .then((next) => {
          if (!cancelled) setStatus(next);
        })
        .catch(() => {
          // Leave the last answer standing; a failed read is not news about the drive.
        });
    void load();
    const timer = setInterval(() => void load(), pollMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pollMs, tick]);

  const refresh = useCallback(() => setTick((n) => n + 1), []);

  /** Runs one of the bridge's actions and keeps the answer it returns. */
  const act = useCallback(async (action: 'chooseMirror' | 'copyNow') => {
    const bridge = window.lumora?.backup;
    if (!bridge) return;
    setStatus(await bridge[action]());
  }, []);

  return { status, refresh, act };
}
