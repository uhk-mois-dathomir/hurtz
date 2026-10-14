import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { defaultRentalInterval, formatDateTime, toDateTimeLocal } from '../../../shared/utils/date';
import { getVehicle } from '../../vehicles/api/vehicles.api';
import { getCurrentUser } from '../../auth/api/auth.api';
import { ApiError } from '../../../shared/api/http';
import type { ReservationQuote } from '../../../shared/api/types';
import { createReservation, quoteReservation } from '../api/reservations.api';

const rentalPeriodSchema = z
  .object({
    startAt: z.string().min(1),
    endAt: z.string().min(1),
  })
  .superRefine((value, context) => {
    if (new Date(value.endAt).getTime() <= new Date(value.startAt).getTime()) {
      context.addIssue({ code: 'custom', path: ['endAt'], message: 'End must be after start' });
    }
  });

type RentalPeriodForm = z.infer<typeof rentalPeriodSchema>;

function formatMoney(amount: number, currency: string): string {
  return `${amount.toLocaleString('cs-CZ')} ${currency}`;
}

export function CreateReservationPage() {
  const { vehicleId } = useParams();
  const [searchParams] = useSearchParams();
  const fallback = defaultRentalInterval();
  const initialStart = searchParams.get('startAt');
  const initialEnd = searchParams.get('endAt');

  const form = useForm<RentalPeriodForm>({
    resolver: zodResolver(rentalPeriodSchema),
    defaultValues: {
      startAt: initialStart === null ? fallback.startAt : toDateTimeLocal(new Date(initialStart)),
      endAt: initialEnd === null ? fallback.endAt : toDateTimeLocal(new Date(initialEnd)),
    },
  });

  const vehicleQuery = useQuery({
    queryKey: ['vehicle', vehicleId],
    queryFn: () => getVehicle(vehicleId ?? ''),
    enabled: vehicleId !== undefined,
  });

  const userQuery = useQuery({ queryKey: ['auth-user'], queryFn: getCurrentUser, retry: false });

  const quoteMutation = useMutation({
    mutationFn: (value: RentalPeriodForm) =>
      quoteReservation({
        vehicleId: vehicleId ?? '',
        startAt: new Date(value.startAt).toISOString(),
        endAt: new Date(value.endAt).toISOString(),
      }),
  });

  const confirmMutation = useMutation({
    // Replay the server's own terms so the fingerprint still describes this booking.
    mutationFn: (quote: ReservationQuote) =>
      createReservation({
        vehicleId: quote.vehicle.id,
        startAt: quote.startAt,
        endAt: quote.endAt,
        pickupBranchId: quote.pickupBranchId,
        returnBranchId: quote.returnBranchId,
        quoteFingerprint: quote.fingerprint,
      }),
    onError: (error: Error) => {
      // A rejected quote is no longer bookable; the customer has to accept a new price.
      if (error instanceof ApiError && error.status === 409) quoteMutation.reset();
    },
  });

  // Editing the period invalidates the quote the customer was shown.
  const periodField = (name: keyof RentalPeriodForm) => {
    const field = form.register(name);
    return {
      ...field,
      onChange: async (event: React.ChangeEvent<HTMLInputElement>) => {
        quoteMutation.reset();
        confirmMutation.reset();
        await field.onChange(event);
      },
    };
  };

  if (vehicleQuery.isLoading) return <div className="panel">Loading vehicle…</div>;
  if (vehicleQuery.isError) return <div className="error-panel">{vehicleQuery.error.message}</div>;
  if (vehicleQuery.data === undefined) return <div className="panel">Vehicle not found.</div>;

  const vehicle = vehicleQuery.data;
  const quote = quoteMutation.data;
  const reservation = confirmMutation.data;
  const isSignedIn = userQuery.data !== undefined;

  if (reservation !== undefined) {
    return (
      <section className="success-card stack-md">
        <p className="eyebrow">Reservation {reservation.reservationNumber} confirmed</p>
        <h1>
          {vehicle.make} {vehicle.model} is yours.
        </h1>
        <p>
          {formatDateTime(reservation.startAt)} → {formatDateTime(reservation.endAt)}
        </p>
        <p className="muted">
          Pick-up at {reservation.pickupBranchNameSnapshot}, return at{' '}
          {reservation.returnBranchNameSnapshot}
        </p>
        <p className="price-large">
          {formatMoney(reservation.totalPrice, reservation.currency)} total
        </p>
        {reservation.depositAmountSnapshot > 0 && (
          <p className="muted">
            Refundable deposit:{' '}
            {formatMoney(reservation.depositAmountSnapshot, reservation.currency)}
          </p>
        )}
        <Link className="button button-primary" to="/reservations">
          View my reservations
        </Link>
      </section>
    );
  }

  return (
    <section className="checkout-layout">
      <aside className="summary-card">
        <p className="eyebrow">Your car</p>
        <h2>
          {vehicle.make} {vehicle.model}
        </h2>
        <p className="muted">
          {vehicle.category} · {vehicle.transmission} · {vehicle.seats} seats
        </p>
        <div className="vehicle-price">
          <strong>{vehicle.dailyRate.toLocaleString('cs-CZ')} Kč</strong>
          <span>/ day</span>
        </div>

        {quote !== undefined && (
          <dl className="stack-md">
            <div>
              <dt className="muted">Rental period</dt>
              <dd>
                {formatDateTime(quote.startAt)} → {formatDateTime(quote.endAt)} · {quote.rentalDays}{' '}
                {quote.rentalDays === 1 ? 'day' : 'days'}
              </dd>
            </div>
            <div>
              <dt className="muted">Branches</dt>
              <dd>
                {quote.pickupBranchName} → {quote.returnBranchName}
              </dd>
            </div>
            <div>
              <dt className="muted">Mileage included</dt>
              <dd>
                {quote.includedKmSnapshot === null
                  ? 'Unlimited'
                  : `${quote.includedKmSnapshot.toLocaleString('cs-CZ')} km, then ${formatMoney(
                      quote.extraKmRateSnapshot,
                      quote.currency,
                    )} / km`}
              </dd>
            </div>
            <div>
              <dt className="muted">Late return</dt>
              <dd>
                {quote.lateReturnHourlyRateSnapshot === 0
                  ? 'No late fee'
                  : `${formatMoney(quote.lateReturnHourlyRateSnapshot, quote.currency)} per started hour`}
              </dd>
            </div>
            <div>
              <dt className="muted">Refundable deposit</dt>
              <dd>{formatMoney(quote.depositAmount, quote.currency)}</dd>
            </div>
            <div>
              <dt className="muted">Total</dt>
              <dd className="price-large">{formatMoney(quote.totalPrice, quote.currency)}</dd>
            </div>
          </dl>
        )}
      </aside>

      <form
        className="form-card stack-md"
        onSubmit={(event) => {
          void form.handleSubmit((value) => quoteMutation.mutate(value))(event);
        }}
      >
        <div>
          <p className="eyebrow">Reservation details</p>
          <h1>Book your car</h1>
        </div>
        <div className="form-grid">
          <label>
            Pick-up
            <input type="datetime-local" {...periodField('startAt')} />
          </label>
          <label>
            Return
            <input type="datetime-local" {...periodField('endAt')} />
            <span className="field-error">{form.formState.errors.endAt?.message}</span>
          </label>
        </div>

        {userQuery.error instanceof ApiError && userQuery.error.status === 401 && (
          <div className="panel">
            Sign in to complete your booking.{' '}
            <Link
              to={`/account?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`}
            >
              Sign in or register
            </Link>
          </div>
        )}

        {quoteMutation.isError && <div className="error-panel">{quoteMutation.error.message}</div>}
        {confirmMutation.isError && (
          <div className="error-panel">{confirmMutation.error.message}</div>
        )}

        {quote === undefined ? (
          <button
            className="button button-primary"
            type="submit"
            disabled={quoteMutation.isPending}
          >
            {quoteMutation.isPending ? 'Checking price…' : 'Show price'}
          </button>
        ) : (
          <>
            <p className="muted">
              Confirming accepts the price shown on the left. If it changed in the meantime, you
              will be asked to review a new quote.
            </p>
            <button
              className="button button-primary"
              type="button"
              disabled={confirmMutation.isPending || !isSignedIn}
              onClick={() => confirmMutation.mutate(quote)}
            >
              {confirmMutation.isPending
                ? 'Creating reservation…'
                : `Confirm for ${formatMoney(quote.totalPrice, quote.currency)}`}
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => {
                quoteMutation.reset();
                confirmMutation.reset();
              }}
            >
              Change dates
            </button>
          </>
        )}
      </form>
    </section>
  );
}
