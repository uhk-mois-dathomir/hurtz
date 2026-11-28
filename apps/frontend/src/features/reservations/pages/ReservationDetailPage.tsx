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
import { getReservationStatement, PaymentHistory } from '../../payments';
import { cancelReservation, getMyReservation } from '../api/reservations.api';
import { ChangeReservationDatesForm } from '../components/ChangeReservationDatesForm';
import { formatMoney } from '../../../shared/utils/money';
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

  const statementQuery = useQuery({
    queryKey: [queryKeys.reservationStatement, reservationId],
    queryFn: () => getReservationStatement(reservationId),
    enabled: reservationId !== '',
  });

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
                      <StatusTag status={reservation.status} />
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
                    <QueryPanel
                      isPending={statementQuery.isPending}
                      error={statementQuery.error}
                      loadingLabel={tr('Loading statement…')}
                    >
                      {statementQuery.data !== undefined && (
                        <dl className="spec-grid">
                          <div>
                            <dt className="muted">{tr('Base rent')}</dt>
                            <dd>
                              {formatMoney(
                                statementQuery.data.baseRent,
                                statementQuery.data.currency,
                              )}
                            </dd>
                          </div>

                          <div>
                            <dt className="muted">{tr('Total due')}</dt>
                            <dd className="price-large">
                              {formatMoney(
                                statementQuery.data.totalDue,
                                statementQuery.data.currency,
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt className="muted">{tr('Paid')}</dt>
                            <dd>
                              {formatMoney(
                                statementQuery.data.rentalPaid,
                                statementQuery.data.currency,
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt className="muted">{tr('Remaining')}</dt>
                            <dd>
                              {formatMoney(
                                statementQuery.data.rentalRemaining,
                                statementQuery.data.currency,
                              )}
                            </dd>
                          </div>
                        </dl>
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
