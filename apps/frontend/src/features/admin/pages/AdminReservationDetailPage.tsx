import { ApiError } from '../../../shared/api/http';
import { useT } from '../../../shared/i18n/translate';
import { useLanguage } from '../../../shared/i18n/language';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router-dom';

import { BackLink } from '../../../shared/components/BackLink';
import { ConfirmDialog } from '../../../shared/components/ConfirmDialog';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { StatusTag } from '../../../shared/components/StatusTag';
import { Interval } from '../../../shared/components/Interval';
import { formatDateTime } from '../../../shared/utils/date';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { formatMoney } from '../../../shared/utils/money';
import { getCustomerProfile } from '../../customers/api/customers.api';
import {
  getAdminReservation,
  getDriverVerification,
  markNoShow,
  pickupReservation,
  returnReservation,
} from '../../reservations/api/reservation-admin.api';
import { HandoverForm } from '../components/HandoverForm';
import { ReservationBilling } from '../components/ReservationBilling';

export function AdminReservationDetailPage() {
  const tr = useT();
  const { language } = useLanguage();
  const { reservationId = '' } = useParams();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [isNoShowConfirmOpen, setNoShowConfirmOpen] = useState(false);

  const reservationQuery = useQuery({
    queryKey: ['admin-reservation', reservationId],
    queryFn: () => getAdminReservation(reservationId),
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
      queryClient.invalidateQueries({ queryKey: ['driver-verification', reservationId] }),
      queryClient.invalidateQueries({ queryKey: ['fleet-vehicle', reservation?.vehicle.id] }),
      queryClient.invalidateQueries({
        queryKey: ['fleet-vehicle-history', reservation?.vehicle.id],
      }),
      queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
      queryClient.invalidateQueries({ queryKey: ['reservation-statement', reservationId] }),
      queryClient.invalidateQueries({ queryKey: ['admin-reservations'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['fleet'] }),
    ]);
  };

  const noShowMutation = useMutation({
    mutationFn: () => markNoShow(reservationId),
    onSuccess: refresh,
    onError: (error: Error) =>
      setActionError(error instanceof ApiError ? error.getLocalizedMessage() : error.message),
  });

  const isAwaitingPickup = reservation?.status === 'CONFIRMED' && reservation.pickupAt === null;
  const isOnRental =
    reservation?.status === 'CONFIRMED' &&
    reservation.pickupAt !== null &&
    reservation.returnAt === null;

  return (
    <div className="wa-stack wa-gap-xl">
      <section className="wa-split">
        <div>
          <p className="eyebrow">{tr('Admin · Reservation')}</p>
          <h1>{reservation?.reservationNumber ?? 'Reservation'}</h1>
          <BackLink to="/admin/reservations" label="Back to reservations" />
        </div>
      </section>

      {actionError !== null && (
        <wa-callout variant="danger" role="alert">
          <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
          {actionError}
        </wa-callout>
      )}

      <QueryPanel
        isPending={reservationQuery.isPending}
        error={reservationQuery.error}
        loadingLabel={tr('Loading reservation…')}
      >
        {reservation !== undefined && (
          <div className="detail-layout">
            <wa-card>
              <div className="wa-stack wa-gap-m">
                <div className="wa-stack wa-gap-2xs wa-align-items-start">
                  <h2>
                    {reservation.vehicle.make} {reservation.vehicle.model}
                  </h2>
                  <StatusTag status={reservation.status} />
                </div>
                <dl className="spec-grid">
                  <div>
                    <dt className="muted">{tr('Customer')}</dt>
                    <dd>
                      {reservation.customerName}
                      <br />
                      <span className="muted">{reservation.customerEmail}</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="muted">{tr('Rental')}</dt>
                    <dd>
                      <Interval
                        from={formatDateTime(reservation.startAt)}
                        to={formatDateTime(reservation.endAt)}
                      />
                    </dd>
                  </div>
                  <div>
                    <dt className="muted">{tr('Branches')}</dt>
                    <dd>
                      <Interval
                        from={reservation.pickupBranchNameSnapshot}
                        to={reservation.returnBranchNameSnapshot}
                      />
                    </dd>
                  </div>
                  <div>
                    <dt className="muted">{tr('Base price')}</dt>
                    <dd>{formatMoney(reservation.totalPrice, reservation.currency)}</dd>
                  </div>
                </dl>

                {reservation.pickupAt !== null && (
                  <p className="muted">
                    {tr('Picked up')} {formatDateTime(reservation.pickupAt)} ·{' '}
                    {reservation.pickupOdometerKm?.toLocaleString(
                      language === 'cs' ? 'cs-CZ' : 'en-GB',
                    )}{' '}
                    km
                    {reservation.pickupConditionNotes !== null &&
                      ` · ${reservation.pickupConditionNotes}`}
                  </p>
                )}
                {reservation.returnAt !== null && (
                  <p className="muted">
                    {tr('Returned')} {formatDateTime(reservation.returnAt)} ·{' '}
                    {reservation.returnOdometerKm?.toLocaleString(
                      language === 'cs' ? 'cs-CZ' : 'en-GB',
                    )}{' '}
                    km
                    {reservation.returnConditionNotes !== null &&
                      ` · ${reservation.returnConditionNotes}`}
                  </p>
                )}

                {isAwaitingPickup && (
                  <>
                    <HandoverForm
                      title={tr('Hand over the car')}
                      submitLabel={tr('Confirm pick-up')}
                      odometerHint={0}
                      onSubmit={async (values) => {
                        setActionError(null);
                        await pickupReservation(reservationId, values);
                        await refresh();
                      }}
                    />
                    <button
                      className="wa-neutral wa-outlined"
                      type="button"
                      disabled={noShowMutation.isPending}
                      onClick={() => {
                        setActionError(null);
                        setNoShowConfirmOpen(true);
                      }}
                    >
                      <wa-icon name="user-xmark"></wa-icon>
                      <span>{tr(noShowMutation.isPending ? 'Saving…' : 'Mark as no-show')}</span>
                    </button>
                    {isNoShowConfirmOpen && (
                      <ConfirmDialog
                        title="Mark this reservation as a no-show?"
                        subject={reservation.customerName}
                        description="The booking closes as a no-show, the car is released for other bookings and the pick-up can no longer be recorded."
                        confirmLabel="Mark as no-show"
                        isPending={noShowMutation.isPending}
                        onCancel={() => setNoShowConfirmOpen(false)}
                        onConfirm={() => {
                          setNoShowConfirmOpen(false);
                          noShowMutation.mutate();
                        }}
                      />
                    )}
                    <p className="muted">
                      {tr(
                        'Pick-up is possible up to 12 hours before the rental starts if the car is free, within branch opening hours, and with a valid category B licence.',
                      )}
                    </p>
                  </>
                )}

                {isOnRental && (
                  <HandoverForm
                    title={tr('Take the car back')}
                    submitLabel={tr('Confirm return')}
                    odometerHint={reservation.pickupOdometerKm ?? 0}
                    minimumOdometerKm={reservation.pickupOdometerKm ?? 0}
                    onSubmit={async (values) => {
                      setActionError(null);
                      await returnReservation(reservationId, values);
                      await refresh();
                    }}
                  />
                )}
              </div>
            </wa-card>

            <div className="wa-stack wa-gap-xl">
              <wa-card>
                <h2 slot="header">{tr('Driver licence')}</h2>
                <QueryPanel
                  isPending={verificationQuery.isPending}
                  error={verificationQuery.error}
                  loadingLabel={tr('Loading licence…')}
                >
                  {verificationQuery.data?.snapshot === null ? (
                    <>
                      <wa-callout variant="warning" size="s">
                        <wa-icon slot="icon" name="id-card"></wa-icon>
                        {tr(
                          "No licence snapshot yet. It is captured when the car is handed over, so the details below come from the customer's profile and are not proof of eligibility.",
                        )}
                      </wa-callout>
                      {profileQuery.data !== undefined && (
                        <dl className="spec-grid">
                          <div>
                            <dt className="muted">{tr('Number')}</dt>
                            <dd>{profileQuery.data.driverLicenseNumber ?? EMPTY_VALUE}</dd>
                          </div>
                          <div>
                            <dt className="muted">{tr('Valid until')}</dt>
                            <dd>{profileQuery.data.driverLicenseValidUntil ?? EMPTY_VALUE}</dd>
                          </div>
                          <div>
                            <dt className="muted">{tr('Categories')}</dt>
                            <dd>
                              {profileQuery.data.driverLicenseCategories.length === 0
                                ? EMPTY_VALUE
                                : profileQuery.data.driverLicenseCategories.join(', ')}
                            </dd>
                          </div>
                        </dl>
                      )}
                    </>
                  ) : (
                    <dl className="spec-grid">
                      <div>
                        <dt className="muted">{tr('Number')}</dt>
                        <dd>{verificationQuery.data?.snapshot?.driverLicenseNumber}</dd>
                      </div>
                      <div>
                        <dt className="muted">{tr('Valid until')}</dt>
                        <dd>{verificationQuery.data?.snapshot?.driverLicenseValidUntil}</dd>
                      </div>
                      <div>
                        <dt className="muted">{tr('Categories')}</dt>
                        <dd>
                          {verificationQuery.data?.snapshot?.driverLicenseCategories.join(', ')}
                        </dd>
                      </div>
                      <div>
                        <dt className="muted">{tr('Captured')}</dt>
                        <dd>
                          {formatDateTime(verificationQuery.data?.snapshot?.capturedAt ?? '')}
                        </dd>
                      </div>
                    </dl>
                  )}
                </QueryPanel>
              </wa-card>

              <ReservationBilling reservationId={reservationId} currency={reservation.currency} />
            </div>
          </div>
        )}
      </QueryPanel>
    </div>
  );
}
