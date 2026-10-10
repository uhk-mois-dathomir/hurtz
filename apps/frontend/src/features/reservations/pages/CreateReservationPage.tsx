import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { defaultRentalInterval, formatDateTime, toDateTimeLocal } from '../../../shared/utils/date';
import { getVehicle } from '../../vehicles/api/vehicles.api';
import { getCurrentUser } from '../../auth/api/auth.api';
import { ApiError } from '../../../shared/api/http';
import { createReservation } from '../api/reservations.api';

const reservationSchema = z
  .object({
    startAt: z.string().min(1),
    endAt: z.string().min(1),
  })
  .superRefine((value, context) => {
    if (new Date(value.endAt).getTime() <= new Date(value.startAt).getTime()) {
      context.addIssue({ code: 'custom', path: ['endAt'], message: 'End must be after start' });
    }
  });

type ReservationForm = z.infer<typeof reservationSchema>;

export function CreateReservationPage() {
  const { vehicleId } = useParams();
  const [searchParams] = useSearchParams();
  const fallback = defaultRentalInterval();
  const initialStart = searchParams.get('startAt');
  const initialEnd = searchParams.get('endAt');

  const form = useForm<ReservationForm>({
    resolver: zodResolver(reservationSchema),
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

  const mutation = useMutation({
    mutationFn: (value: ReservationForm) =>
      createReservation({
        vehicleId: vehicleId ?? '',
        startAt: new Date(value.startAt).toISOString(),
        endAt: new Date(value.endAt).toISOString(),
      }),
  });

  if (vehicleQuery.isLoading) return <div className="panel">Loading vehicle…</div>;
  if (vehicleQuery.isError) return <div className="error-panel">{vehicleQuery.error.message}</div>;
  if (vehicleQuery.data === undefined) return <div className="panel">Vehicle not found.</div>;

  const vehicle = vehicleQuery.data;

  if (mutation.data !== undefined) {
    return (
      <section className="success-card stack-md">
        <p className="eyebrow">Reservation confirmed</p>
        <h1>
          {vehicle.make} {vehicle.model} is yours.
        </h1>
        <p>
          {formatDateTime(mutation.data.startAt)} → {formatDateTime(mutation.data.endAt)}
        </p>
        <p className="price-large">{mutation.data.totalPrice.toLocaleString('cs-CZ')} Kč total</p>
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
      </aside>

      <form
        className="form-card stack-md"
        onSubmit={(event) => {
          void form.handleSubmit((value) => mutation.mutate(value))(event);
        }}
      >
        <div>
          <p className="eyebrow">Reservation details</p>
          <h1>Book your car</h1>
        </div>
        <div className="form-grid">
          <label>
            Pick-up
            <input type="datetime-local" {...form.register('startAt')} />
          </label>
          <label>
            Return
            <input type="datetime-local" {...form.register('endAt')} />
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
        {mutation.isError && <div className="error-panel">{mutation.error.message}</div>}
        <button
          className="button button-primary"
          type="submit"
          disabled={mutation.isPending || userQuery.data === undefined}
        >
          {mutation.isPending ? 'Creating reservation…' : 'Confirm reservation'}
        </button>
      </form>
    </section>
  );
}
