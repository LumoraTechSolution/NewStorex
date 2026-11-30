'use client';

import { useBackupMirror } from '@/lib/useBackupMirror';

/**
 * Warns when the second-drive backup copy is missing or old (M7-09).
 *
 * Production builds only. With no cloud, the copy on a USB stick or second drive is the only one
 * that survives this PC's disk dying, and a copy that quietly stopped two weeks ago is found out on
 * exactly the morning it was needed. Selling is never affected, and the words say so.
 */
export function BackupNotice() {
  const { status } = useBackupMirror();

  if (!status || status.edition !== 'local') return null;
  if (status.state === 'ok' || status.state === 'waiting') return null;

  const label = status.state === 'not-set' ? 'NO BACKUP DRIVE' : 'BACKUP DRIVE COPY IS OLD';
  const detail =
    status.state === 'not-set'
      ? 'Backups are only on this computer. Choose a USB drive in Back office → Backups.'
      : `${status.lastCopiedAt ? `Last copied ${new Date(status.lastCopiedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.` : 'Nothing copied yet.'} Plug the backup drive in, then Back office → Backups → Copy now. Selling is unaffected.`;

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-hair text-pending flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-4 py-2 text-xs"
    >
      <span aria-hidden="true">!</span>
      <span className="font-semibold uppercase tracking-wider">{label}</span>
      <span className="text-ink-3">{detail}</span>
    </div>
  );
}
