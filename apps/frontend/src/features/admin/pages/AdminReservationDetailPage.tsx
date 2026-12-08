import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { queryKeys } from '../../../shared/api/query-keys';
import { useT } from '../../../shared/i18n/translate';
import { useLanguage } from '../../../shared/i18n/language';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import { ChangeReservationDatesForm, DropoffReport } from '../../reservations';
import { BackLink } from '../../../shared/components/BackLink';
import { ConfirmDialog } from '../../../shared/components/ConfirmDialog';
import { PaymentStatusTag } from '../../../shared/components/PaymentStatusTag';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { StatusTag } from '../../../shared/components/StatusTag';
import { Interval } from '../../../shared/components/Interval';
import { formatDateTime } from '../../../shared/utils/date';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { formatMoney } from '../../../shared/utils/money';
import { getCustomerProfile } from '../../customers/api/customers.api';
import { getFleetVehicle } from '../../fleet/api/fleet.api';
import {
  cancelAdminReservation,
  changeAdminReservation,
  getAdminReservation,
  getDriverVerification,
  getPickupReadiness,
  markNoShow,
  pickupReservation,
  quoteAdminReservationChange,
  returnReservation,
  type AdminReservation,
} from '../../reservations/api/reservation-admin.api';
import { CustomerHandoverReports } from '../components/CustomerHandoverReports';
import { HandoverForm } from '../components/HandoverForm';
import { HandoverReadiness } from '../components/HandoverReadiness';
import { ReservationBilling } from '../components/ReservationBilling';
import { PageHeader } from '../../../shared/components/PageHeader';

export function AdminReservationDetailPage() {
  const tr = useT();
  const { language } = useLanguage();
  const { reservationId = '' } = useParams();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<Error | null>(null);
  const [isNoShowConfirmOpen, setNoShowConfirmOpen] = useState(false);

  const reservationQuery = useQuery({
    queryKey: [queryKeys.adminReservation, reservationId],
    queryFn: () => getAdminReservation(reservationId),
    enabled: reservationId !== '',
  });
  const verificationQuery = useQuery({
    queryKey: [queryKeys.driverVerification, reservationId],
    queryFn: () => getDriverVerification(reservationId),
    enabled: reservationId !== '',
  });

  const reservation = reservationQuery.data;
  // Taken from the reservation itself, not from the licence snapshot, so the
  // profile is reachable before the car is handed over.
  const customerUserId = reservation?.customerUserId ?? null;
  const vehicleId = reservation?.vehicle.id ?? '';

  const profileQuery = useQuery({
    queryKey: [queryKeys.customerProfile, customerUserId],
    queryFn: () => getCustomerProfile(customerUserId ?? ''),
    enabled: customerUserId !== null,
  });
  const isAwaitingPickup = reservation?.status === 'CONFIRMED' && reservation.pickupAt === null;
  const isOnRental =
    reservation?.status === 'CONFIRMED' &&
    reservation.pickupAt !== null &&
    reservation.returnAt === null;
  // The last recorded odometer pre-fills the hand-over and shows whether the car is ready.
  const vehicleQuery = useQuery({
    queryKey: [queryKeys.fleetVehicle, vehicleId],
    queryFn: () => getFleetVehicle(vehicleId),
    enabled: isAwaitingPickup,
  });
  const pickupReadinessQuery = useQuery({
    queryKey: [queryKeys.adminReservation, reservationId, 'pickup-readiness'],
    queryFn: () => getPickupReadiness(reservationId),
    enabled: isAwaitingPickup,
  });

  const { hash } = useLocation();
  const hasReservation = reservation !== undefined;
  // List actions link to a panel of this page; the browser cannot scroll to it
  // until the reservation has rendered, so the scroll follows the data.
  useEffect(() => {
    if (!hasReservation || hash === '') return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hasReservation, hash]);

  const refresh = async (): Promise<void> => {
    await invalidateRentalData(queryClient);
  };

  const noShowMutation = useMutation({
    mutationFn: () => markNoShow(reservationId),
    onSuccess: refresh,
    onError: (error: Error) => setActionError(error),
  });

  const format = (value: number | null | undefined) =>
    value?.toLocaleString(language === 'cs' ? 'cs-CZ' : 'en-GB') ?? EMPTY_VALUE;

  return (
    <div className="wa-stack wa-gap-xl">
      <div className="wa-stack wa-gap-s">
        <BackLink to="/admin/reservations" label="Back to reservations" />
        <PageHeader title={reservation?.reservationNumber ?? tr('Reservation')} />
      </div>

      {actionError !== null && <ErrorPanel error={actionError} />}

      <QueryPanel
        isPending={reservationQuery.isPending}
        error={reservationQuery.error}
        loadingLabel={tr('Loading reservation…')}
      >
        {reservation !== undefined && (
          <div className="detail-layout">
            <div className="wa-stack wa-gap-xl">
              <wa-card>
                <div className="wa-stack wa-gap-m">
                  <div className="wa-stack wa-gap-2xs wa-align-items-start">
                    <h2>
                      {reservation.vehicle.make} {reservation.vehicle.model}
                    </h2>
                    <div className="wa-cluster wa-gap-xs">
                      <StatusTag status={reservation.status} />
                      <PaymentStatusTag status={reservation.balance.paymentStatus} />
                    </div>
                  </div>
                  <DropoffReport reservation={reservation} />
                  <dl className="spec-grid">
                    <div>
                      <dt className="muted">{tr('Customer')}</dt>
                      <dd>
                        {customerUserId === null ? (
                          reservation.customerName
                        ) : (
                          <Link to={`/admin/customers/${customerUserId}`}>
                            {reservation.customerName}
                          </Link>
                        )}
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
                      <dt className="muted">{tr('Price')}</dt>
                      <dd>{formatMoney(reservation.totalPrice, reservation.currency)}</dd>
                    </div>
                  </dl>

                  {reservation.pickupAt !== null && (
                    <p className="muted">
                      {tr('Picked up')} {formatDateTime(reservation.pickupAt)} ·{' '}
                      {format(reservation.pickupOdometerKm)} km
                      {reservation.pickupFuelPercent !== null &&
                        ` · ${tr('Fuel')} ${reservation.pickupFuelPercent} %`}
                      {reservation.pickupConditionNotes !== null &&
                        ` · ${reservation.pickupConditionNotes}`}
                    </p>
                  )}
                  {reservation.returnAt !== null && (
                    <p className="muted">
                      {tr('Returned')} {formatDateTime(reservation.returnAt)} ·{' '}
                      {format(reservation.returnOdometerKm)} km
                      {reservation.returnFuelPercent !== null &&
                        ` · ${tr('Fuel')} ${reservation.returnFuelPercent} %`}
                      {reservation.returnConditionNotes !== null &&
                        ` · ${reservation.returnConditionNotes}`}
                    </p>
                  )}
                </div>
              </wa-card>

              {isAwaitingPickup && (
                <wa-card id="handover" className="anchor-section">
                  <div className="wa-stack wa-gap-m">
                    <HandoverReadiness
                      customerUserId={customerUserId}
                      customerProfile={profileQuery.data}
                      readiness={pickupReadinessQuery.data}
                      isPending={pickupReadinessQuery.isPending}
                      error={pickupReadinessQuery.error}
                      onProfileUpdated={async () => {
                        await Promise.all([profileQuery.refetch(), pickupReadinessQuery.refetch()]);
                      }}
                    />
                    <HandoverForm
                      key={vehicleQuery.data?.odometerKm ?? 'unknown'}
                      mode="pickup"
                      title={tr('Hand over the car')}
                      submitLabel={tr('Confirm pick-up')}
                      odometerHint={vehicleQuery.data?.odometerKm ?? 0}
                      fuelType={reservation.vehicle.fuelType}
                      isBlocked={
                        pickupReadinessQuery.isPending ||
                        pickupReadinessQuery.isError ||
                        pickupReadinessQuery.data?.canPickup !== true
                      }
                      blockedMessage={
                        pickupReadinessQuery.isPending
                          ? tr('Waiting for server pick-up readiness check…')
                          : pickupReadinessQuery.isError
                            ? tr('Pick-up readiness could not be verified by the server.')
                            : tr(
                                'Resolve the blocking checks above (e.g. driver details or opening hours) before confirming pick-up.',
                              )
                      }
                      onSubmit={async (values) => {
                        setActionError(null);
                        await pickupReservation(reservationId, values);
                        await refresh();
                      }}
                    />
                    <p className="muted">
                      {tr(
                        'Pick-up is only possible on the scheduled start day during branch opening hours if the car is free and the driver profile is complete. For another day, reschedule the reservation first.',
                      )}
                    </p>
                    <wa-divider></wa-divider>
                    <button
                      className="wa-neutral wa-outlined wa-align-self-start"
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
                  </div>
                </wa-card>
              )}

              {isOnRental && (
                <wa-card id="handover" className="anchor-section">
                  <HandoverForm
                    mode="return"
                    title={tr('Take the car back')}
                    submitLabel={tr('Confirm return')}
                    odometerHint={reservation.pickupOdometerKm ?? 0}
                    fuelType={reservation.vehicle.fuelType}
                    pickupOdometerKm={reservation.pickupOdometerKm ?? 0}
                    pickupFuelPercent={reservation.pickupFuelPercent}
                    onSubmit={async (values) => {
                      setActionError(null);
                      await returnReservation(reservationId, values);
                      await refresh();
                    }}
                  />
                </wa-card>
              )}

              <ReservationChanges reservation={reservation} onChanged={refresh} />

              {reservation.pickupAt !== null && (
                <CustomerHandoverReports
                  reservationId={reservationId}
                  pickupOdometerKm={reservation.pickupOdometerKm}
                  returnOdometerKm={reservation.returnOdometerKm}
                />
              )}
            </div>

            <div className="wa-stack wa-gap-xl">
              <div id="billing" className="anchor-section">
                <ReservationBilling
                  reservationId={reservationId}
                  reservationNumber={reservation.reservationNumber}
                />
              </div>

              <wa-card>
                <h2 slot="header">{tr('Driver licence')}</h2>
                <QueryPanel
                  isPending={verificationQuery.isPending}
                  error={verificationQuery.error}
                  loadingLabel={tr('Loading licence…')}
                >
                  {verificationQuery.data === undefined ||
                  verificationQuery.data.snapshot === null ? (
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
            </div>
          </div>
        )}
      </QueryPanel>
    </div>
  );
}

interface ReservationChangesProps {
  readonly reservation: AdminReservation;
  readonly onChanged: () => Promise<void>;
}

/**
 * Staff reschedule, extend or cancel a booking through the same server rules a
 * customer is held to; the server only lifts the "not after the pick-up time"
 * limit on cancellation, and every change lands in the audit trail.
 */
function ReservationChanges({ reservation, onChanged }: ReservationChangesProps) {
  const tr = useT();
  const [reason, setReason] = useState('');
  const [isConfirmOpen, setConfirmOpen] = useState(false);
  const cancelMutation = useMutation({
    mutationFn: () =>
      cancelAdminReservation(reservation.id, reason.trim() === '' ? undefined : reason.trim()),
    onSuccess: onChanged,
  });
  const isOpen = reservation.status === 'CONFIRMED' && reservation.returnAt === null;
  const canChangeDates =
    isOpen &&
    reservation.afterHoursReturnReportedAt === null &&
    new Date(reservation.endAt).getTime() > Date.now() &&
    (reservation.pickupAt !== null || new Date(reservation.startAt).getTime() > Date.now());
  const canCancel = isOpen && reservation.pickupAt === null;

  if (!canChangeDates && !canCancel) return null;

  return (
    <wa-card>
      <h2 slot="header">{tr('Change or cancel')}</h2>
      <div className="wa-stack wa-gap-l">
        {canChangeDates && (
          <ChangeReservationDatesForm
            reservation={reservation}
            onChanged={onChanged}
            quoteChange={quoteAdminReservationChange}
            applyChange={changeAdminReservation}
          />
        )}
        {canChangeDates && canCancel && <wa-divider></wa-divider>}
        {canCancel && (
          <div className="wa-stack wa-gap-s">
            <h3>{tr('Cancel reservation')}</h3>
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
              onClick={() => setConfirmOpen(true)}
            >
              <wa-icon name="ban"></wa-icon>
              <span>{tr(cancelMutation.isPending ? 'Cancelling…' : 'Cancel reservation')}</span>
            </button>
            {isConfirmOpen && (
              <ConfirmDialog
                title="Cancel this reservation?"
                subject={`${reservation.reservationNumber} · ${reservation.customerName}`}
                description="The car is released for other bookings. Payments already received stay on record and can be refunded from the billing panel."
                confirmLabel="Cancel reservation"
                cancelLabel="Keep the reservation"
                isPending={cancelMutation.isPending}
                onCancel={() => setConfirmOpen(false)}
                onConfirm={() => {
                  setConfirmOpen(false);
                  cancelMutation.mutate();
                }}
              />
            )}
          </div>
        )}
      </div>
    </wa-card>
  );
}
