import { useT } from '../../../shared/i18n/translate';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Pagination } from '../../../shared/components/Pagination';
import { ApiError } from '../../../shared/api/http';
import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { getMyReservations } from '../api/reservations.api';

const MY_RESERVATIONS_PAGE_SIZE = 10;

export function MyReservationsPage() {
  const tr = useT();
  const [page, setPage] = useState(1);
  const reservationsQuery = useQuery({
    queryKey: ['my-reservations', page],
    queryFn: () => getMyReservations({ page, limit: MY_RESERVATIONS_PAGE_SIZE }),
    retry: false,
  });
  const reservationsPage = reservationsQuery.data;
  const reservations = reservationsPage?.items;
  if (reservationsQuery.error instanceof ApiError && reservationsQuery.error.status === 401) {
    return (
      <section className="panel stack-md">
        <h1>{tr('My reservations')}</h1>
        <p>{tr('Sign in to see the reservations belonging to your account.')}</p>
        <Link className="button button-primary" to="/account">
          {tr('Sign in')}
        </Link>
      </section>
    );
  }

  return (
    <div className="stack-lg">
      <section>
        <p className="eyebrow">{tr('Customer area')}</p>
        <h1>{tr('My reservations')}</h1>
        <p className="muted">
          {tr('Only reservations belonging to your signed-in account are shown.')}
        </p>
      </section>
      {reservationsQuery.isLoading && <div className="panel">{tr('Loading reservations…')}</div>}
      {reservationsQuery.isError && (
        <div className="error-panel">
          {reservationsQuery.error instanceof ApiError
            ? reservationsQuery.error.getLocalizedMessage()
            : reservationsQuery.error.message}
        </div>
      )}
      {reservations?.length === 0 && <div className="panel">{tr('No reservations found.')}</div>}

      <div className="reservation-list">
        {reservations?.map((reservation) => (
          <article className="reservation-card" key={reservation.id}>
            <div>
              <span className="pill">{tr(reservation.status)}</span>
              <h2>
                {reservation.vehicle.make} {reservation.vehicle.model}
              </h2>
              <p className="muted">
                {reservation.reservationNumber} · {reservation.pickupBranchNameSnapshot}
              </p>
            </div>
            <div>
              <strong>{formatDateTime(reservation.startAt)}</strong>
              <span className="reservation-arrow">→</span>
              <strong>{formatDateTime(reservation.endAt)}</strong>
            </div>
            <div className="stack-md">
              <strong className="price-large">
                {formatMoney(reservation.totalPrice, reservation.currency)}
              </strong>
              <Link className="button button-secondary" to={`/reservations/${reservation.id}`}>
                {tr('Detail and billing')}
              </Link>
            </div>
          </article>
        ))}
      </div>
      {reservationsPage !== undefined && (
        <Pagination
          page={reservationsPage.page}
          limit={reservationsPage.limit}
          total={reservationsPage.total}
          hasMore={reservationsPage.hasMore}
          onPageChange={setPage}
        />
      )}
    </div>
  );
}
