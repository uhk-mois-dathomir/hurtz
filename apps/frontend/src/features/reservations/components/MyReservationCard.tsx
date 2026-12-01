import { Link } from 'react-router-dom';

import type { MyReservation } from '../../../shared/api/types';
import { PaymentStatusTag } from '../../../shared/components/PaymentStatusTag';
import { StatusTag } from '../../../shared/components/StatusTag';
import { useT } from '../../../shared/i18n/translate';
import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { CardPaymentButton } from '../../payments';
import { VehicleThumbnail } from '../../vehicles/components/VehicleThumbnail';

/**
 * Everything a customer checks at a glance: car, where and when, the price and
 * whether it is paid, with the actions the booking allows right now.
 */
export function MyReservationCard({ reservation }: { readonly reservation: MyReservation }) {
  const tr = useT();
  const { balance } = reservation;
  const canPayByCard = reservation.status !== 'CANCELLED' && reservation.status !== 'NO_SHOW';

  return (
    <wa-card className="reservation-card">
      <div className="reservation-card-layout">
        <VehicleThumbnail thumbnail={reservation.vehicleThumbnail} />
        <div className="wa-stack wa-gap-s">
          <div className="wa-cluster wa-gap-xs">
            <StatusTag status={reservation.status} />
            <PaymentStatusTag status={balance.paymentStatus} />
            {reservation.afterHoursReturnReportedAt && !reservation.returnAt && (
              <wa-tag variant="warning" size="s" pill>
                {tr('Drop-off reported · awaiting inspection')}
              </wa-tag>
            )}
          </div>
          <div>
            <h2>
              {reservation.vehicle.make} {reservation.vehicle.model}
            </h2>
            <p className="muted">{reservation.reservationNumber}</p>
          </div>
          <dl className="spec-grid">
            <div>
              <dt className="muted">{tr('Pick-up')}</dt>
              <dd>
                {formatDateTime(reservation.startAt)} · {reservation.pickupBranchNameSnapshot}
              </dd>
            </div>
            <div>
              <dt className="muted">{tr('Return')}</dt>
              <dd>
                {formatDateTime(reservation.endAt)} · {reservation.returnBranchNameSnapshot}
              </dd>
            </div>
            <div>
              <dt className="muted">{tr('Total price')}</dt>
              <dd>{formatMoney(reservation.totalPrice, reservation.currency)}</dd>
            </div>
            <div>
              <dt className="muted">
                {tr(balance.overpaidAmount > 0 ? 'Overpayment to refund' : 'Remaining to pay')}
              </dt>
              <dd>
                {formatMoney(
                  balance.overpaidAmount > 0 ? balance.overpaidAmount : balance.remainingAmount,
                  reservation.currency,
                )}
              </dd>
            </div>
          </dl>
          <div className="wa-cluster wa-gap-s">
            <Link
              className="wa-button wa-neutral wa-outlined"
              to={`/reservations/${reservation.id}`}
            >
              {tr('Reservation detail')}
            </Link>
            {canPayByCard && balance.remainingAmount > 0 && (
              <CardPaymentButton
                reservationId={reservation.id}
                reference={reservation.reservationNumber}
                amount={balance.remainingAmount}
                currency={reservation.currency}
              />
            )}
          </div>
        </div>
      </div>
    </wa-card>
  );
}
