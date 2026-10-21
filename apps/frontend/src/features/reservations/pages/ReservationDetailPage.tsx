import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';
import { getReservationStatement } from '../../payments/api/payments.api';
import { cancelReservation, getMyReservation } from '../api/reservations.api';
import { getReservationCharges } from '../api/reservation-admin.api';
import { ChangeReservationDatesForm } from '../components/ChangeReservationDatesForm';
import { formatMoney } from '../../../shared/utils/money';

export function ReservationDetailPage() {
  const { reservationId = '' } = useParams();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');

  const reservationQuery = useQuery({
    queryKey: ['reservation', reservationId],
    queryFn: () => getMyReservation(reservationId),
    enabled: reservationId !== '',
  });
  const chargesQuery = useQuery({
    queryKey: ['reservation-charges', reservationId],
    queryFn: () => getReservationCharges(reservationId),
    enabled: reservationId !== '',
  });
  const statementQuery = useQuery({
    queryKey: ['reservation-statement', reservationId],
    queryFn: () => getReservationStatement(reservationId),
    enabled: reservationId !== '',
  });

  const refresh = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['reservation', reservationId] }),
      queryClient.invalidateQueries({ queryKey: ['reservation-statement', reservationId] }),
      queryClient.invalidateQueries({ queryKey: ['my-reservations'] }),
      queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
    ]);
  };

  const cancelMutation = useMutation({
    mutationFn: () => cancelReservation(reservationId, reason.trim() === '' ? undefined : reason),
    onSuccess: refresh,
  });

  return (
    <div className="stack-lg">
      <section>
        <p className="eyebrow">Customer area</p>
        <h1>Reservation detail</h1>
        <Link to="/reservations">← Back to my reservations</Link>
      </section>

      <QueryPanel
        isPending={reservationQuery.isPending}
        error={reservationQuery.error}
        loadingLabel="Loading reservation…"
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
              new Date(reservation.endAt).getTime() > Date.now();

            return (
              <div className="detail-layout">
                <section className="detail-card stack-md">
                  <div>
                    <p className="eyebrow">{reservation.reservationNumber}</p>
                    <h2>
                      {reservation.vehicle.make} {reservation.vehicle.model}
                    </h2>
                    <span className={`status status-${reservation.status.toLowerCase()}`}>
                      {reservation.status}
                    </span>
                  </div>

                  <dl className="spec-grid">
                    <div>
                      <dt className="muted">Pick-up</dt>
                      <dd>
                        {formatDateTime(reservation.startAt)} ·{' '}
                        {reservation.pickupBranchNameSnapshot}
                      </dd>
                    </div>
                    <div>
                      <dt className="muted">Return</dt>
                      <dd>
                        {formatDateTime(reservation.endAt)} · {reservation.returnBranchNameSnapshot}
                      </dd>
                    </div>
                    <div>
                      <dt className="muted">Rental days</dt>
                      <dd>{reservation.rentalDays}</dd>
                    </div>
                    <div>
                      <dt className="muted">Daily rate</dt>
                      <dd>{formatMoney(reservation.dailyRateSnapshot, reservation.currency)}</dd>
                    </div>
                    <div>
                      <dt className="muted">Mileage included</dt>
                      <dd>
                        {reservation.includedKmSnapshot === null
                          ? 'Unlimited'
                          : `${reservation.includedKmSnapshot.toLocaleString('cs-CZ')} km`}
                      </dd>
                    </div>
                    <div>
                      <dt className="muted">Deposit</dt>
                      <dd>
                        {formatMoney(reservation.depositAmountSnapshot, reservation.currency)}
                      </dd>
                    </div>
                  </dl>

                  {reservation.pickupAt !== null && (
                    <p className="muted">
                      Picked up {formatDateTime(reservation.pickupAt)} at{' '}
                      {reservation.pickupOdometerKm?.toLocaleString('cs-CZ')} km
                      {reservation.pickupFuelPercent !== null &&
                        `, fuel ${reservation.pickupFuelPercent}%`}
                    </p>
                  )}
                  {reservation.returnAt !== null && (
                    <p className="muted">
                      Returned {formatDateTime(reservation.returnAt)} at{' '}
                      {reservation.returnOdometerKm?.toLocaleString('cs-CZ')} km
                      {reservation.returnFuelPercent !== null &&
                        `, fuel ${reservation.returnFuelPercent}%`}
                    </p>
                  )}
                  {reservation.cancelledAt !== null && (
                    <p className="muted">
                      Cancelled {formatDateTime(reservation.cancelledAt)}
                      {reservation.cancellationReason !== null &&
                        ` — ${reservation.cancellationReason}`}
                    </p>
                  )}

                  {canCancel && (
                    <div className="stack-md">
                      <label>
                        Cancellation reason (optional)
                        <input
                          maxLength={500}
                          value={reason}
                          onChange={(event) => setReason(event.target.value)}
                        />
                      </label>
                      {cancelMutation.isError && (
                        <div className="error-panel">{cancelMutation.error.message}</div>
                      )}
                      <button
                        className="button button-secondary"
                        type="button"
                        disabled={cancelMutation.isPending}
                        onClick={() => cancelMutation.mutate()}
                      >
                        {cancelMutation.isPending ? 'Cancelling…' : 'Cancel reservation'}
                      </button>
                    </div>
                  )}

                  {canChangeDates && (
                    <ChangeReservationDatesForm reservation={reservation} onChanged={refresh} />
                  )}
                </section>

                <section className="detail-card stack-md">
                  <h2>Billing</h2>
                  <QueryPanel
                    isPending={statementQuery.isPending}
                    error={statementQuery.error}
                    loadingLabel="Loading statement…"
                  >
                    {statementQuery.data !== undefined && (
                      <dl className="spec-grid">
                        <div>
                          <dt className="muted">Base rent</dt>
                          <dd>
                            {formatMoney(
                              statementQuery.data.baseRent,
                              statementQuery.data.currency,
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt className="muted">Extra charges</dt>
                          <dd>
                            {formatMoney(
                              statementQuery.data.chargesTotal,
                              statementQuery.data.currency,
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt className="muted">Total due</dt>
                          <dd className="price-large">
                            {formatMoney(
                              statementQuery.data.totalDue,
                              statementQuery.data.currency,
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt className="muted">Paid</dt>
                          <dd>
                            {formatMoney(
                              statementQuery.data.rentalPaid,
                              statementQuery.data.currency,
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt className="muted">Remaining</dt>
                          <dd>
                            {formatMoney(
                              statementQuery.data.rentalRemaining,
                              statementQuery.data.currency,
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt className="muted">Deposit held</dt>
                          <dd>
                            {formatMoney(
                              statementQuery.data.depositHeld,
                              statementQuery.data.currency,
                            )}
                          </dd>
                        </div>
                      </dl>
                    )}
                  </QueryPanel>

                  <h3>Charges</h3>
                  <QueryPanel
                    isPending={chargesQuery.isPending}
                    error={chargesQuery.error}
                    loadingLabel="Loading charges…"
                  >
                    {chargesQuery.data?.length === 0 ? (
                      <p className="muted">No extra charges.</p>
                    ) : (
                      <table className="fleet-table">
                        <thead>
                          <tr>
                            <th>Kind</th>
                            <th>Description</th>
                            <th>Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {chargesQuery.data?.map((charge) => (
                            <tr key={charge.id}>
                              <td>{charge.kind}</td>
                              <td>
                                {charge.description}
                                {charge.voidedAt !== null && ' (voided)'}
                              </td>
                              <td>{formatMoney(charge.amount, charge.currency)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </QueryPanel>
                </section>
              </div>
            );
          })()}
      </QueryPanel>
    </div>
  );
}
