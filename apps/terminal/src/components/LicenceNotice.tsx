'use client';

import { useEntitlement } from '@/lib/useEntitlement';
import { daysUntil, formatDay, useLicence, type Licence } from '@/lib/useLicence';

/**
 * The licence strip: says what has stopped, what has not, and what to do.
 *
 * Two builds, two sources:
 *
 * - **Local (production), M7-08.** The offline key. Silent while it is VALID; a notice from 14
 *   days before expiry; a louder one through the 14 days of grace; and a plain statement once new
 *   sales have stopped. Every state but the last says **selling is unaffected**, because that is
 *   the one thing the person at the counter needs to know.
 * - **Hybrid (test), M4-09.** The cloud's cached entitlement, exactly as before: a lapsed licence
 *   stops data reaching the cloud and never stops a sale.
 *
 * Nothing here is dismissable — a notice the cashier can close is a notice the owner never sees.
 */
export function LicenceNotice() {
  const { licence } = useLicence();
  const { entitlement } = useEntitlement();

  if (licence && licence.edition === 'local') {
    return <LocalLicenceNotice licence={licence} />;
  }

  if (!entitlement || !entitlement.known || entitlement.licensed) {
    return null;
  }

  const ended = entitlement.licenceExpiresAt ? formatDate(entitlement.licenceExpiresAt) : null;
  const plan = entitlement.planName ?? entitlement.planCode;

  return (
    <Strip
      tone="danger"
      label={ended ? `LICENCE ENDED ${ended}` : 'LICENCE NOT CURRENT'}
      detail={`${plan ? `${plan} · ` : ''}Selling is unaffected — sales are saved here and will sync once it is renewed.`}
    />
  );
}

function LocalLicenceNotice({ licence }: { licence: Licence }) {
  const stops = licence.salesStopOn;
  const where = 'Enter a new key in Back office → Licence.';

  switch (licence.state) {
    case 'EXPIRING': {
      const days = licence.expiresAt ? daysUntil(licence.expiresAt) : 0;
      return (
        <Strip
          tone="pending"
          label={
            days <= 0 ? 'LICENCE ENDS TODAY' : `LICENCE ENDS IN ${days} DAY${days === 1 ? '' : 'S'}`
          }
          detail={`Valid to ${formatDay(licence.expiresAt)}. Selling is unaffected. Ask Lumora Tech to renew, then enter the new key in Back office → Licence.`}
        />
      );
    }
    case 'GRACE':
      return (
        <Strip
          tone="danger"
          label={`LICENCE ENDED ${formatDay(licence.expiresAt)}`}
          detail={`Selling works for now. New sales stop on ${formatDay(stops)} unless it is renewed. ${where}`}
        />
      );
    case 'UNLICENSED':
      return (
        <Strip
          tone="danger"
          label="NO LICENCE"
          detail={`${licence.problem ?? 'This till has no licence key.'} New sales stop on ${formatDay(stops)}. Send code ${licence.machineCode ?? ''} to Lumora Tech, then enter the key in Back office → Licence.`}
        />
      );
    case 'BLOCKED':
      return (
        <Strip
          tone="danger"
          label="LICENCE RUN OUT — NEW SALES STOPPED"
          detail={`Refunds, shifts, reports and backups still work. ${where} This till's code: ${licence.machineCode ?? ''}.`}
        />
      );
    default:
      return null;
  }
}

function Strip({
  tone,
  label,
  detail,
}: {
  tone: 'pending' | 'danger';
  label: string;
  detail: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`border-hair flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-4 py-2 text-xs ${
        tone === 'danger' ? 'text-danger' : 'text-pending'
      }`}
    >
      {/* Colour never carries meaning on its own (§A): the mark is decorative and the words say it. */}
      <span aria-hidden="true">!</span>
      <span className="font-semibold uppercase tracking-wider">{label}</span>
      <span className="text-ink-3">{detail}</span>
    </div>
  );
}

/**
 * Day, month, year, in that order. Deliberately not the MM/DD/YYYY the IRD mandates on a tax
 * invoice (M5-09): that format is a legal requirement about a document, not a habit to spread
 * across the interface, and a Sri Lankan shopkeeper reads 03/04 as the third of April.
 */
function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
