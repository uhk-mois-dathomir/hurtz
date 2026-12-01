import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '../../../shared/api/query-keys';
import type { FleetVehicle } from '../../../shared/api/types';
import { DriverReadinessList } from '../../../shared/components/DriverReadinessList';
import { useT } from '../../../shared/i18n/translate';
import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { getCustomerDriverReadiness } from '../../customers/api/customers.api';
import type { AdminReservation } from '../../reservations/api/reservation-admin.api';

/** Mirrors the server's early pick-up allowance (RentalLifecycleService). */
const EARLY_PICKUP_MS = 12 * 60 * 60 * 1000;

interface HandoverReadinessProps {
  readonly reservation: AdminReservation;
  readonly vehicle: Pick<FleetVehicle, 'status'> | undefined;
}

interface CheckRowProps {
  readonly isOk: boolean;
  readonly label: string;
  readonly detail: string;
}

function CheckRow({ isOk, label, detail }: CheckRowProps) {
  return (
    <li className={isOk ? 'check-ok' : 'check-failed'}>
      <wa-icon name={isOk ? 'circle-check' : 'circle-exclamation'}></wa-icon>
      <span>{label}</span>
      <span className="muted">{detail}</span>
    </li>
  );
}

/**
 * What the counter needs to know before handing the keys over. Only the server
 * decides whether pick-up is allowed; an unpaid rent is shown, not enforced.
 */
export function HandoverReadiness({ reservation, vehicle }: HandoverReadinessProps) {
  const tr = useT();
  const customerUserId = reservation.customerUserId;
  const readinessQuery = useQuery({
    queryKey: [queryKeys.customerProfile, customerUserId, 'readiness', reservation.endAt],
    queryFn: () =>
      getCustomerDriverReadiness(customerUserId ?? '', {
        startAt: reservation.startAt,
        endAt: reservation.endAt,
      }),
    enabled: customerUserId !== null,
  });
  const pickupOpensAt = new Date(new Date(reservation.startAt).getTime() - EARLY_PICKUP_MS);
  const isPickupWindowOpen = Date.now() >= pickupOpensAt.getTime();
  const { balance } = reservation;

  return (
    <section className="wa-stack wa-gap-s">
      <h3>{tr('Before the hand-over')}</h3>
      <ul className="check-list">
        <CheckRow
          isOk={isPickupWindowOpen}
          label={tr('Reservation is valid')}
          detail={
            isPickupWindowOpen
              ? tr('In order')
              : `${tr('Pick-up opens at')} ${formatDateTime(pickupOpensAt.toISOString())}`
          }
        />
        <CheckRow
          isOk={vehicle?.status === 'AVAILABLE'}
          label={tr('Vehicle is available')}
          detail={vehicle === undefined ? tr('Loading…') : tr(vehicle.status)}
        />
        <CheckRow
          isOk={balance.remainingAmount === 0}
          label={tr('Rent is paid')}
          detail={
            balance.remainingAmount === 0
              ? tr('In order')
              : `${tr('Remaining to pay')} ${formatMoney(balance.remainingAmount, reservation.currency)}`
          }
        />
      </ul>
      {readinessQuery.data !== undefined && (
        <>
          <h4>{tr('Driver profile')}</h4>
          <DriverReadinessList checks={readinessQuery.data.checks} />
        </>
      )}
    </section>
  );
}
