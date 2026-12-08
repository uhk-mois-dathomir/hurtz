import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { queryKeys } from '../../../shared/api/query-keys';
import { useT } from '../../../shared/i18n/translate';
import { useLanguage } from '../../../shared/i18n/language';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router-dom';

import { AfterHoursReturnPanel } from '../components/AfterHoursReturnPanel';
import { BackLink } from '../../../shared/components/BackLink';
import { ConfirmDialog } from '../../../shared/components/ConfirmDialog';
import { StatusTag } from '../../../shared/components/StatusTag';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';
import {
  BillingSummary,
  CardGatewayNote,
  CardPaymentButton,
  CheckoutReturnNotice,
  PaymentHistory,
  useReservationStatement,
} from '../../payments';
import { cancelReservation, getMyReservation } from '../api/reservations.api';
import { ChangeReservationDatesForm } from '../components/ChangeReservationDatesForm';
import { HandoverReportsPanel } from '../components/HandoverReportsPanel';
import { formatMoney } from '../../../shared/utils/money';
import { PaymentStatusTag } from '../../../shared/components/PaymentStatusTag';
import { PageHeader } from '../../../shared/components/PageHeader';

export function ReservationDetailPage() {
  const tr = useT();
  const { language } = useLanguage();
  const { reservationId = '' } = useParams();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [isCancelConfirmOpen, setCancelConfirmOpen] = useState(false);

  const reservationQuery = useQuery({
    queryKey: [queryKeys.reservation, reservationId],
    queryFn: () => getMyReservation(reservationId),
    enabled: reservationId !== '',
  });

  const statementQuery = useReservationStatement(reservationId);

  const refresh = async (): Promise<void> => {
    await invalidateRentalData(queryClient);
  };

  const cancelMutation = useMutation({
    mutationFn: () => cancelReservation(reservationId, reason.trim() === '' ? undefined : reason),
    onSuccess: refresh,
  });

  return (
    <div className="wa-stack wa-gap-xl">
      <div className="wa-stack wa-gap-s">
        <BackLink to="/reservations" label="Back to my reservations" />
        <PageHeader title={tr('Reservation detail')} />
      </div>

      <QueryPanel
        isPending={reservationQuery.isPending}
        error={reservationQuery.error}
        loadingLabel={tr('Loading reservation…')}
      >
        {reservationQuery.data !== undefined &&
          (() => {
            const reservation = reservationQuery.data;
            const canCancel =
              reservation.status === 'CONFIRMED' &&
              reservation.pickupAt === null &&
              new Date(reservation.startAt).getTime() > Date.now();
            // Before pick-up the window may move; during the rental it may only be
            // extended. A finished or cancelled booking can no longer change.
            const canChangeDates =
              reservation.status === 'CONFIRMED' &&
              reservation.returnAt === null &&
              reservation.afterHoursReturnReportedAt === null &&
              new Date(reservation.endAt).getTime() > Date.now();

            return (
              <div className="detail-layout">
                <wa-card>
                  <div className="wa-stack wa-gap-m">
                    <div>
                      <h2>
                        {reservation.vehicle.make} {reservation.vehicle.model}
                      </h2>
                      <p className="muted">{reservation.reservationNumber}</p>
                      <div className="wa-cluster wa-gap-xs">
                        <StatusTag status={reservation.status} />
                        <PaymentStatusTag status={reservation.balance.paymentStatus} />
                      </div>
                    </div>

                    <dl className="spec-grid">
                      <div>
                        <dt className="muted">{tr('Pick-up')}</dt>
                        <dd>
                          {formatDateTime(reservation.startAt)} ·{' '}
                          {reservation.pickupBranchNameSnapshot}
                        </dd>
                      </div>
                      <div>
                        <dt className="muted">{tr('Return')}</dt>
                        <dd>
                          {formatDateTime(reservation.endAt)} ·{' '}
                          {reservation.returnBranchNameSnapshot}
                        </dd>
                      </div>
                      <div>
                        <dt className="muted">{tr('Rental days')}</dt>
                        <dd>{reservation.rentalDays}</dd>
                      </div>
                      <div>
                        <dt className="muted">{tr('Daily rate')}</dt>
                        <dd>{formatMoney(reservation.dailyRateSnapshot, reservation.currency)}</dd>
                      </div>
                    </dl>

                    {reservation.pickupAt !== null && (
                      <p className="muted">
                        {tr('Picked up')} {formatDateTime(reservation.pickupAt)} {tr('at')}{' '}
                        {reservation.pickupOdometerKm?.toLocaleString(
                          language === 'cs' ? 'cs-CZ' : 'en-GB',
                        )}{' '}
                        km
                        {reservation.pickupFuelPercent !== null &&
                          `, ${tr('Fuel')} ${reservation.pickupFuelPercent}%`}
                      </p>
                    )}
                    {reservation.returnAt !== null && (
                      <p className="muted">
                        {tr('Returned')} {formatDateTime(reservation.returnAt)} {tr('at')}{' '}
                        {reservation.returnOdometerKm?.toLocaleString(
                          language === 'cs' ? 'cs-CZ' : 'en-GB',
                        )}{' '}
                        km
                        {reservation.returnFuelPercent !== null &&
                          `, ${tr('Fuel')} ${reservation.returnFuelPercent}%`}
                      </p>
                    )}
                    {reservation.pickupConditionNotes && (
                      <p>
                        <strong>{tr('Pick-up condition notes')}:</strong>{' '}
                        {reservation.pickupConditionNotes}
                      </p>
                    )}
                    {reservation.returnConditionNotes && (
                      <p>
                        <strong>{tr('Return condition notes')}:</strong>{' '}
                        {reservation.returnConditionNotes}
                      </p>
                    )}
                    {reservation.cancelledAt !== null && (
                      <p className="muted">
                        {tr('Cancelled')} {formatDateTime(reservation.cancelledAt)}
                        {reservation.cancellationReason !== null &&
                          `, ${reservation.cancellationReason}`}
                      </p>
                    )}

                    <HandoverReportsPanel reservation={reservation} />
                    <AfterHoursReturnPanel key={reservation.id} reservation={reservation} />
                    {canCancel && (
                      <div className="wa-stack wa-gap-s">
                        <label>
                          {tr('Cancellation reason (optional)')}
                          <input
                            maxLength={500}
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                          />
                        </label>
                        {cancelMutation.isError && <ErrorPanel error={cancelMutation.error} />}
                        <button
                          className="wa-danger wa-outlined wa-align-self-start"
                          type="button"
                          disabled={cancelMutation.isPending}
                          onClick={() => setCancelConfirmOpen(true)}
                        >
                          <wa-icon name="ban"></wa-icon>
                          <span>
                            {tr(cancelMutation.isPending ? 'Cancelling…' : 'Cancel reservation')}
                          </span>
                        </button>
                        {isCancelConfirmOpen && (
                          <ConfirmDialog
                            title="Cancel this reservation?"
                            subject={`${reservation.vehicle.make} ${reservation.vehicle.model} · ${formatDateTime(reservation.startAt)}`}
                            description="The booking is released and cannot be restored. A new booking has to be made instead."
                            confirmLabel="Cancel reservation"
                            cancelLabel="Keep the reservation"
                            isPending={cancelMutation.isPending}
                            onCancel={() => setCancelConfirmOpen(false)}
                            onConfirm={() => {
                              setCancelConfirmOpen(false);
                              cancelMutation.mutate();
                            }}
                          />
                        )}
                      </div>
                    )}

                    {canChangeDates && (
                      <ChangeReservationDatesForm reservation={reservation} onChanged={refresh} />
                    )}
                  </div>
                </wa-card>

                <wa-card>
                  <h2 slot="header">{tr('Billing')}</h2>
                  <div className="wa-stack wa-gap-m">
                    <CheckoutReturnNotice />
                    <QueryPanel
                      isPending={statementQuery.isPending}
                      error={statementQuery.error}
                      loadingLabel={tr('Loading statement…')}
                    >
                      {statementQuery.data !== undefined && (
                        <>
                          <BillingSummary statement={statementQuery.data} />
                          {statementQuery.data.canCollectPayment && (
                            <div className="wa-stack wa-gap-2xs wa-align-items-start">
                              <CardPaymentButton
                                reservationId={reservationId}
                                reference={reservation.reservationNumber}
                                amount={statementQuery.data.remainingAmount}
                                currency={statementQuery.data.currency}
                              />
                              <CardGatewayNote />
                            </div>
                          )}
                          {statementQuery.data.overpaidAmount > 0 && (
                            <wa-callout variant="neutral">
                              <wa-icon slot="icon" name="rotate-left"></wa-icon>
                              {tr(
                                'The branch refunds the overpayment; you do not need to do anything.',
                              )}
                            </wa-callout>
                          )}
                        </>
                      )}
                    </QueryPanel>
                    <PaymentHistory key={reservationId} reservationId={reservationId} />
                  </div>
                </wa-card>
              </div>
            );
          })()}
      </QueryPanel>
    </div>
  );
}
