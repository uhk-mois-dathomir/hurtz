import { Link } from 'react-router-dom';

import type { Branch, Reservation } from '../../../shared/api/types';
import { Interval } from '../../../shared/components/Interval';
import { PaymentStatusTag } from '../../../shared/components/PaymentStatusTag';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { CardPaymentButton, useReservationStatement } from '../../payments';
import { BookingSteps } from './BookingSteps';
import { ReturnInstructions } from './ReturnInstructions';

interface BookingConfirmationProps {
  readonly reservation: Reservation;
  readonly returnBranch: Branch | undefined;
}

/**
 * Last step of the booking: the reservation exists, and the customer either pays
 * now through the demo gateway or later from the reservation detail. A declined
 * or abandoned payment leaves the single booking untouched.
 */
export function BookingConfirmation({ reservation, returnBranch }: BookingConfirmationProps) {
  const tr = useT();
  const statementQuery = useReservationStatement(reservation.id);
  const statement = statementQuery.data;
  const isPaid = statement !== undefined && statement.remainingAmount === 0;

  return (
    <div className="wa-stack wa-gap-l">
      <BookingSteps current={5} />
      <wa-card appearance="filled-outlined">
        <div className="wa-stack wa-gap-m wa-align-items-start">
          <wa-tag variant="success" appearance="filled" pill>
            <wa-icon name="circle-check"></wa-icon>
            {tr('Reservation confirmed')}
          </wa-tag>
          <div>
            <h1>
              {reservation.vehicle.make} {reservation.vehicle.model}
            </h1>
            <p className="muted">
              {tr('Reservation')} {reservation.reservationNumber}
            </p>
          </div>
          <Interval
            from={formatDateTime(reservation.startAt)}
            to={formatDateTime(reservation.endAt)}
          />
          <p className="muted">
            {tr('Pick-up')}: {reservation.pickupBranchNameSnapshot}, {tr('Return')}:{' '}
            {reservation.returnBranchNameSnapshot}
          </p>
          {returnBranch && <ReturnInstructions branch={returnBranch} />}
          <p className="price">
            <strong className="price-large">
              {formatMoney(reservation.totalPrice, reservation.currency)}
            </strong>
            <span className="muted">{tr('Total')}</span>
          </p>

          <QueryPanel
            isPending={statementQuery.isPending}
            error={statementQuery.error}
            loadingLabel={tr('Loading statement…')}
          >
            {statement !== undefined && (
              <div className="wa-stack wa-gap-s wa-align-items-start">
                <div className="wa-cluster wa-gap-xs">
                  <span className="muted">{tr('Status')}</span>
                  <PaymentStatusTag status={statement.paymentStatus} />
                </div>
                {isPaid ? (
                  <Link
                    className="wa-button wa-brand wa-accent"
                    to={`/reservations/${reservation.id}`}
                  >
                    <wa-icon name="list-check"></wa-icon>
                    <span>{tr('Reservation detail')}</span>
                  </Link>
                ) : (
                  <>
                    <div className="wa-cluster wa-gap-s">
                      {statement.canCollectPayment && (
                        <CardPaymentButton
                          reservationId={reservation.id}
                          reference={reservation.reservationNumber}
                          amount={statement.remainingAmount}
                          currency={statement.currency}
                        />
                      )}
                      <Link
                        className="wa-button wa-neutral wa-outlined"
                        to={`/reservations/${reservation.id}`}
                      >
                        <wa-icon name="clock"></wa-icon>
                        <span>{tr('Pay later')}</span>
                      </Link>
                    </div>
                    <small className="muted">
                      {tr(
                        'Demo payment gateway HurtzPay · no real money is charged. You can pay later from the reservation detail.',
                      )}
                    </small>
                  </>
                )}
              </div>
            )}
          </QueryPanel>
        </div>
      </wa-card>
    </div>
  );
}
