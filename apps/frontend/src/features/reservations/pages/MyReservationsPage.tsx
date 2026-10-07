import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { formatDateTime } from '../../../shared/utils/date';
import { cancelReservation, getReservationsByEmail } from '../api/reservations.api';

const formSchema = z.object({ email: z.email('Enter a valid e-mail') });
type FormValues = z.infer<typeof formSchema>;

export function MyReservationsPage() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const initialEmail = searchParams.get('email') ?? '';
  const [email, setEmail] = useState(initialEmail);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: initialEmail },
  });

  const reservationsQuery = useQuery({
    queryKey: ['reservations', email],
    queryFn: () => getReservationsByEmail(email),
    enabled: email !== '',
  });

  const cancelMutation = useMutation({
    mutationFn: (reservationId: string) => cancelReservation(reservationId, email),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['reservations', email] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
      ]);
    },
  });

  return (
    <div className="stack-lg">
      <section>
        <p className="eyebrow">Customer area</p>
        <h1>My reservations</h1>
        <p className="muted">For this first MVP, reservations are looked up by e-mail.</p>
      </section>

      <form className="inline-search" onSubmit={form.handleSubmit((value) => setEmail(value.email.trim().toLowerCase()))}>
        <label>
          E-mail
          <input type="email" placeholder="you@example.com" {...form.register('email')} />
          <span className="field-error">{form.formState.errors.email?.message}</span>
        </label>
        <button className="button button-primary" type="submit">
          Find reservations
        </button>
      </form>

      {reservationsQuery.isLoading && <div className="panel">Loading reservations…</div>}
      {reservationsQuery.isError && <div className="error-panel">{reservationsQuery.error.message}</div>}
      {cancelMutation.isError && <div className="error-panel">{cancelMutation.error.message}</div>}
      {reservationsQuery.data?.length === 0 && <div className="panel">No reservations found.</div>}

      <div className="reservation-list">
        {reservationsQuery.data?.map((reservation) => {
          const canCancel =
            reservation.status === 'CONFIRMED' && new Date(reservation.startAt).getTime() > Date.now();

          return (
            <article className="reservation-card" key={reservation.id}>
              <div>
                <span className="pill">{reservation.status}</span>
                <h2>
                  {reservation.vehicle.make} {reservation.vehicle.model}
                </h2>
                <p className="muted">{reservation.vehicle.branchName}</p>
              </div>
              <div>
                <strong>{formatDateTime(reservation.startAt)}</strong>
                <span className="reservation-arrow">→</span>
                <strong>{formatDateTime(reservation.endAt)}</strong>
              </div>
              <div className="stack-md">
                <strong className="price-large">{reservation.totalPrice.toLocaleString('cs-CZ')} Kč</strong>
                {canCancel && (
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={cancelMutation.isPending}
                    onClick={() => cancelMutation.mutate(reservation.id)}
                  >
                    Cancel reservation
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
