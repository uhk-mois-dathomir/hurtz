import { useState } from 'react';

import { DriverReadinessList } from '../../../shared/components/DriverReadinessList';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { useT } from '../../../shared/i18n/translate';
import { formatDate, formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import type { CustomerProfile } from '../../customers/api/customers.api';
import type { PickupReadiness } from '../../reservations/api/reservation-admin.api';
import { AdminCustomerProfileForm } from './AdminCustomerProfileForm';

interface HandoverReadinessProps {
  readonly customerUserId: string | null;
  readonly customerProfile: CustomerProfile | undefined;
  readonly readiness: PickupReadiness | undefined;
  readonly isPending: boolean;
  readonly error: unknown;
  readonly onProfileUpdated: () => Promise<void>;
}

const BLOCKER_LABELS = {
  RESERVATION_STATUS: 'Reservation is valid',
  PICKUP_WINDOW: 'Pick-up time window',
  BRANCH_OPEN: 'Pick-up branch is open',
  VEHICLE_AVAILABLE: 'Vehicle is available',
  DRIVER_PROFILE: 'Driver profile complete',
} as const;

function describeCheckDetail(
  tr: (key: string) => string,
  check: PickupReadiness['checks'][number],
): string {
  if (check.isOk) return tr('In order');
  const detail = check.detail ?? null;
  if (check.reasonCode === 'PICKUP_TOO_EARLY' && detail !== null) {
    const formatted = /^\d{4}-\d{2}-\d{2}$/.test(detail)
      ? formatDate(detail)
      : formatDateTime(detail);
    return `${tr('Pick-up only on')} ${formatted} (${tr('reschedule reservation first')})`;
  }
  if (check.reasonCode === 'PICKUP_TOO_LATE' && detail !== null) {
    const formatted = /^\d{4}-\d{2}-\d{2}$/.test(detail)
      ? formatDate(detail)
      : formatDateTime(detail);
    return `${tr('Scheduled pick-up day passed')}: ${formatted} (${tr('mark as no-show or cancel and create a new reservation')})`;
  }
  if (check.reasonCode === 'PICKUP_AFTER_RENTAL_END') {
    return tr('After scheduled rental end');
  }
  if (check.reasonCode === 'PICKUP_EARLY_RESERVATION_CONFLICT') {
    return tr('Earlier booking conflicts with early pick-up');
  }
  if (check.reasonCode === 'PICKUP_EARLY_MAINTENANCE_CONFLICT') {
    return tr('Maintenance block prevents early pick-up');
  }
  if (check.reasonCode === 'VEHICLE_AT_OTHER_BRANCH' && detail !== null) {
    return `${tr('At another branch')}: ${detail}`;
  }
  if (check.reasonCode === 'VEHICLE_NOT_AVAILABLE' && detail !== null) {
    return tr(detail);
  }
  if (check.reasonCode === 'CUSTOMER_ACCOUNT_REQUIRED_FOR_PICKUP') {
    return tr('Missing customer record');
  }
  if (check.reasonCode === 'CUSTOMER_DRIVER_NOT_READY') {
    return tr('Incomplete driver profile');
  }
  return detail !== null ? tr(detail) : tr('Blocked');
}

/**
 * Renders authoritative server-side pickup readiness checks and informative payment status.
 * Never reports a loading or error state as passing.
 */
export function HandoverReadiness({
  customerUserId,
  customerProfile,
  readiness,
  isPending,
  error,
  onProfileUpdated,
}: HandoverReadinessProps) {
  const tr = useT();
  const [isEditingProfile, setIsEditingProfile] = useState(false);

  if (isPending) {
    return (
      <section className="wa-stack wa-gap-s">
        <h3>{tr('Before the hand-over')}</h3>
        <p className="muted">
          <wa-spinner></wa-spinner> {tr('Checking pick-up readiness…')}
        </p>
      </section>
    );
  }

  if (error !== null && error !== undefined) {
    return (
      <section className="wa-stack wa-gap-s">
        <h3>{tr('Before the hand-over')}</h3>
        <ErrorPanel error={error} />
      </section>
    );
  }

  if (readiness === undefined) return null;

  const { payment, driverReadiness } = readiness;
  const canEditProfile = customerUserId !== null && customerProfile !== undefined;

  return (
    <section className="wa-stack wa-gap-m">
      <h3>{tr('Before the hand-over')}</h3>

      <ul className="check-list">
        {readiness.checks.map((check) => (
          <li key={check.code} className={check.isOk ? 'check-ok' : 'check-failed'}>
            <wa-icon name={check.isOk ? 'circle-check' : 'circle-exclamation'}></wa-icon>
            <span>{tr(BLOCKER_LABELS[check.code])}</span>
            <span className="muted">{describeCheckDetail(tr, check)}</span>
          </li>
        ))}
      </ul>

      {payment.paymentStatus !== 'NOTHING_DUE' && (
        <wa-callout variant={payment.isPaid ? 'success' : 'neutral'} size="s">
          <wa-icon slot="icon" name={payment.isPaid ? 'circle-check' : 'receipt'}></wa-icon>
          <div className="wa-split wa-align-items-center wa-gap-m">
            <span>
              {payment.isPaid
                ? tr('Rent is paid in full.')
                : `${tr('Informative')}: ${tr('Remaining to pay')} ${formatMoney(payment.remainingAmount, payment.currency)} (${tr('does not block hand-over')}).`}
            </span>
            {!payment.isPaid && (
              <a className="wa-button wa-neutral wa-outlined wa-size-s" href="#billing">
                <wa-icon name="receipt"></wa-icon>
                <span>{tr('Collect payment')}</span>
              </a>
            )}
          </div>
        </wa-callout>
      )}

      {driverReadiness !== null && (
        <div className="wa-stack wa-gap-s">
          <div className="wa-split wa-align-items-center wa-gap-m">
            <h4>{tr('Driver profile')}</h4>
            {canEditProfile && !driverReadiness.isReady && (
              <button
                type="button"
                className="wa-neutral wa-outlined wa-size-s"
                onClick={() => setIsEditingProfile((open) => !open)}
              >
                <wa-icon name={isEditingProfile ? 'xmark' : 'pen'}></wa-icon>
                <span>{tr(isEditingProfile ? 'Close editor' : 'Complete details')}</span>
              </button>
            )}
          </div>
          <DriverReadinessList checks={driverReadiness.checks} />
          {isEditingProfile && canEditProfile && (
            <div className="inline-panel">
              <AdminCustomerProfileForm
                userId={customerUserId}
                profile={customerProfile}
                onSaved={async () => {
                  setIsEditingProfile(false);
                  await onProfileUpdated();
                }}
                onCancel={() => setIsEditingProfile(false)}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
