import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { ApiError } from '../../../shared/api/http';
import { formatDateTime } from '../../../shared/utils/date';
import { cancelReservation, getMyReservations } from '../api/reservations.api';

export function MyReservationsPage() {
  const queryClient = useQueryClient();
  const reservationsQuery = useQuery({
    queryKey: ['my-reservations'],
    queryFn: getMyReservations,
    retry: false,
  });
  const cancelMutation = useMutation({
    mutationFn: cancelReservation,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-reservations'] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
      ]);
    },
  });

  if (reservationsQuery.error instanceof ApiError && reservationsQuery.error.status === 401) {
    return (
      <section className="panel stack-md">
        <h1>My reservations</h1>
        <p>Sign in to see the reservations belonging to your account.</p>
        <Link className="button button-primary" to="/account">Sign in</Link>
      </section>
    );
  }

  return (
    <div className="stack-lg">
      <section>
        <p className="eyebrow">Customer area</p>
        <h1>My reservations</h1>
        <p className="muted">Only reservations belonging to your signed-in account are shown.</p>
      </section>
      {reservationsQuery.isLoading && <div className="panel">Loading reservations…</div>}
      {reservationsQuery.isError && <div className="error-panel">{reservationsQuery.error.message}</div>}
      {cancelMutation.isError && <div className="error-panel">{cancelMutation.error.message}</div>}
      {reservationsQuery.data?.length === 0 && <div className="panel">No reservations found.</div>}

      <div className="reservation-list">
        {reservationsQuery.data?.map((reservation) => {
          const canCancel =
            reservation.status === 'CONFIRMED' && reservation.pickupAt === null &&
            new Date(reservation.startAt).getTime() > Date.now();

          return (
            <article className="reservation-card" key={reservation.id}>
              <div>
                <span className="pill">{reservation.status}</span>
                <h2>{reservation.vehicle.make} {reservation.vehicle.model}</h2>
                <p className="muted">{reservation.vehicle.branchName}</p>
              </div>
              <div>
                <strong>{formatDateTime(reservation.startAt)}</strong>
                <span className="reservation-arrow">→</span>
                <strong>{formatDateTime(reservation.endAt)}</strong>
              </div>
              <div className="stack-md">
                <strong className="price-large">{reservation.totalPrice.toLocaleString('cs-CZ')} {reservation.currency}</strong>
                {canCancel && (
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={cancelMutation.isPending}
                    onClick={() => {
                      if (window.confirm('Cancel this reservation?')) cancelMutation.mutate(reservation.id);
                    }}
                  >Cancel reservation</button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
