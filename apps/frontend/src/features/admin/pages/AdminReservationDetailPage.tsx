import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { getCustomerProfile, setDriverLicenseVerified } from '../../customers/api/customers.api';
import {
  getAdminReservation,
  getDriverVerification,
  getReservationCharges,
  markNoShow,
  pickupReservation,
  returnReservation,
  voidReservationCharge,
} from '../../reservations/api/reservation-admin.api';
import { HandoverForm } from '../components/HandoverForm';
import { ReservationBilling } from '../components/ReservationBilling';
import { ReservationChargeForm } from '../components/ReservationChargeForm';

export function AdminReservationDetailPage() {
  const { reservationId = '' } = useParams();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);

  const reservationQuery = useQuery({
    queryKey: ['admin-reservation', reservationId],
    queryFn: () => getAdminReservation(reservationId),
    enabled: reservationId !== '',
  });
  const chargesQuery = useQuery({
    queryKey: ['reservation-charges', reservationId],
    queryFn: () => getReservationCharges(reservationId),
    enabled: reservationId !== '',
  });
  const verificationQuery = useQuery({
    queryKey: ['driver-verification', reservationId],
    queryFn: () => getDriverVerification(reservationId),
    enabled: reservationId !== '',
  });

  const reservation = reservationQuery.data;
  // Taken from the reservation itself, not from the licence snapshot, so the
  // profile is reachable before the car is handed over.
  const customerUserId = reservation?.customerUserId ?? null;

  const profileQuery = useQuery({
    queryKey: ['customer-profile', customerUserId],
    queryFn: () => getCustomerProfile(customerUserId ?? ''),
    enabled: customerUserId !== null,
  });

  const refresh = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-reservation', reservationId] }),
      queryClient.invalidateQueries({ queryKey: ['reservation-charges', reservationId] }),
      queryClient.invalidateQueries({ queryKey: ['reservation-statement', reservationId] }),
      queryClient.invalidateQueries({ queryKey: ['admin-reservations'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['fleet'] }),
    ]);
  };

  const noShowMutation = useMutation({
    mutationFn: () => markNoShow(reservationId),
    onSuccess: refresh,
    onError: (error: Error) => setActionError(error.message),
  });

  const verifyMutation = useMutation({
    mutationFn: (verified: boolean) => setDriverLicenseVerified(customerUserId ?? '', verified),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['customer-profile', customerUserId] });
    },
    onError: (error: Error) => setActionError(error.message),
  });

  const voidChargeMutation = useMutation({
    mutationFn: (chargeId: string) => voidReservationCharge(reservationId, chargeId),
    onSuccess: refresh,
    onError: (error: Error) => setActionError(error.message),
  });

  const isAwaitingPickup = reservation?.status === 'CONFIRMED' && reservation.pickupAt === null;
  const isOnRental =
    reservation?.status === 'CONFIRMED' &&
    reservation.pickupAt !== null &&
    reservation.returnAt === null;

  return (
    <div className="stack-lg">
      <section className="admin-heading">
        <div>
          <p className="eyebrow">Admin · Reservation</p>
          <h1>{reservation?.reservationNumber ?? 'Reservation'}</h1>
          <Link to="/admin/reservations">← Back to reservations</Link>
        </div>
      </section>

      {actionError !== null && <div className="error-panel">{actionError}</div>}

      <QueryPanel
        isPending={reservationQuery.isPending}
        error={reservationQuery.error}
        loadingLabel="Loading reservation…"
      >
        {reservation !== undefined && (
          <div className="detail-layout">
            <section className="detail-card stack-md">
              <div>
                <h2>
                  {reservation.vehicle.make} {reservation.vehicle.model}
                </h2>
                <span className={`status status-${reservation.status.toLowerCase()}`}>
                  {reservation.status}
                </span>
              </div>
              <dl className="spec-grid">
                <div>
                  <dt className="muted">Customer</dt>
                  <dd>
                    {reservation.customerName}
                    <br />
                    <span className="muted">{reservation.customerEmail}</span>
                  </dd>
                </div>
                <div>
                  <dt className="muted">Rental</dt>
                  <dd>
                    {formatDateTime(reservation.startAt)} → {formatDateTime(reservation.endAt)}
                  </dd>
                </div>
                <div>
                  <dt className="muted">Branches</dt>
                  <dd>
                    {reservation.pickupBranchNameSnapshot} → {reservation.returnBranchNameSnapshot}
                  </dd>
                </div>
                <div>
                  <dt className="muted">Base price</dt>
                  <dd>{formatMoney(reservation.totalPrice, reservation.currency)}</dd>
                </div>
              </dl>

              {reservation.pickupAt !== null && (
                <p className="muted">
                  Picked up {formatDateTime(reservation.pickupAt)} ·{' '}
                  {reservation.pickupOdometerKm?.toLocaleString('cs-CZ')} km
                  {reservation.pickupConditionNotes !== null &&
                    ` · ${reservation.pickupConditionNotes}`}
                </p>
              )}
              {reservation.returnAt !== null && (
                <p className="muted">
                  Returned {formatDateTime(reservation.returnAt)} ·{' '}
                  {reservation.returnOdometerKm?.toLocaleString('cs-CZ')} km
                  {reservation.returnConditionNotes !== null &&
                    ` · ${reservation.returnConditionNotes}`}
                </p>
              )}

              {isAwaitingPickup && (
                <>
                  <HandoverForm
                    title="Hand over the car"
                    submitLabel="Confirm pick-up"
                    odometerHint={0}
                    onSubmit={async (values) => {
                      setActionError(null);
                      await pickupReservation(reservationId, values);
                      await refresh();
                    }}
                  />
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={noShowMutation.isPending}
                    onClick={() => {
                      setActionError(null);
                      noShowMutation.mutate();
                    }}
                  >
                    {noShowMutation.isPending ? 'Saving…' : 'Mark as no-show'}
                  </button>
                  <p className="muted">
                    Pick-up is only possible between the rental start and end, inside the branch
                    opening hours, and with a verified category B licence.
                  </p>
                </>
              )}

              {isOnRental && (
                <HandoverForm
                  title="Take the car back"
                  submitLabel="Confirm return"
                  odometerHint={reservation.pickupOdometerKm ?? 0}
                  minimumOdometerKm={reservation.pickupOdometerKm ?? 0}
                  onSubmit={async (values) => {
                    setActionError(null);
                    await returnReservation(reservationId, values);
                    await refresh();
                  }}
                />
              )}
            </section>

            <div className="stack-lg">
              <section className="detail-card stack-md">
                <h2>Driver licence</h2>
                <QueryPanel
                  isPending={verificationQuery.isPending}
                  error={verificationQuery.error}
                  loadingLabel="Loading licence…"
                >
                  {verificationQuery.data?.snapshot === null ? (
                    <>
                      <p className="muted">
                        No licence snapshot yet — it is captured when the car is handed over. The
                        details below come from the customer's profile and are not proof of
                        eligibility.
                      </p>
                      {profileQuery.data !== undefined && (
                        <dl className="spec-grid">
                          <div>
                            <dt className="muted">Number</dt>
                            <dd>{profileQuery.data.driverLicenseNumber ?? '—'}</dd>
                          </div>
                          <div>
                            <dt className="muted">Valid until</dt>
                            <dd>{profileQuery.data.driverLicenseValidUntil ?? '—'}</dd>
                          </div>
                          <div>
                            <dt className="muted">Categories</dt>
                            <dd>
                              {profileQuery.data.driverLicenseCategories.length === 0
                                ? '—'
                                : profileQuery.data.driverLicenseCategories.join(', ')}
                            </dd>
                          </div>
                        </dl>
                      )}
                    </>
                  ) : (
                    <dl className="spec-grid">
                      <div>
                        <dt className="muted">Number</dt>
                        <dd>{verificationQuery.data?.snapshot?.driverLicenseNumber}</dd>
                      </div>
                      <div>
                        <dt className="muted">Valid until</dt>
                        <dd>{verificationQuery.data?.snapshot?.driverLicenseValidUntil}</dd>
                      </div>
                      <div>
                        <dt className="muted">Categories</dt>
                        <dd>
                          {verificationQuery.data?.snapshot?.driverLicenseCategories.join(', ')}
                        </dd>
                      </div>
                      <div>
                        <dt className="muted">Captured</dt>
                        <dd>
                          {formatDateTime(verificationQuery.data?.snapshot?.capturedAt ?? '')}
                        </dd>
                      </div>
                    </dl>
                  )}
                </QueryPanel>

                {profileQuery.data !== undefined && (
                  <div className="card-actions">
                    <span className="muted">
                      {profileQuery.data.driverLicenseVerifiedAt === null
                        ? 'Licence not verified'
                        : `Verified ${formatDateTime(profileQuery.data.driverLicenseVerifiedAt)}`}
                    </span>
                    <button
                      className="button button-secondary"
                      type="button"
                      disabled={verifyMutation.isPending}
                      onClick={() => {
                        setActionError(null);
                        verifyMutation.mutate(profileQuery.data.driverLicenseVerifiedAt === null);
                      }}
                    >
                      {profileQuery.data.driverLicenseVerifiedAt === null
                        ? 'Mark verified'
                        : 'Withdraw verification'}
                    </button>
                  </div>
                )}
              </section>

              <ReservationBilling reservationId={reservationId} currency={reservation.currency} />

              <section className="detail-card stack-md">
                <h2>Extra charges</h2>
                <QueryPanel
                  isPending={chargesQuery.isPending}
                  error={chargesQuery.error}
                  loadingLabel="Loading charges…"
                >
                  {chargesQuery.data?.length === 0 ? (
                    <p className="muted">No charges recorded.</p>
                  ) : (
                    <table className="fleet-table">
                      <thead>
                        <tr>
                          <th>Kind</th>
                          <th>Description</th>
                          <th>Amount</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {chargesQuery.data?.map((charge) => (
                          <tr key={charge.id}>
                            <td>{charge.kind}</td>
                            <td>
                              {charge.description}
                              {charge.source !== null && (
                                <>
                                  {' '}
                                  <span className="pill">{charge.source}</span>
                                </>
                              )}
                            </td>
                            <td>{formatMoney(charge.amount, charge.currency)}</td>
                            <td>
                              {charge.voidedAt === null ? (
                                <button
                                  className="button button-secondary"
                                  type="button"
                                  disabled={voidChargeMutation.isPending}
                                  onClick={() => {
                                    setActionError(null);
                                    voidChargeMutation.mutate(charge.id);
                                  }}
                                >
                                  Void
                                </button>
                              ) : (
                                <span className="muted">voided</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </QueryPanel>
                <ReservationChargeForm reservationId={reservationId} onSaved={refresh} />
              </section>
            </div>
          </div>
        )}
      </QueryPanel>
    </div>
  );
}
