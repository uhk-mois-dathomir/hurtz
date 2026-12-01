import { queryKeys } from '../../../shared/api/query-keys';
import { useT } from '../../../shared/i18n/translate';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { ApiError } from '../../../shared/api/http';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { Pagination } from '../../../shared/components/Pagination';
import { LoadingPanel } from '../../../shared/components/QueryPanel';
import { getMyReservations } from '../api/reservations.api';
import { MyReservationCard } from '../components/MyReservationCard';
import { PageHeader } from '../../../shared/components/PageHeader';

const MY_RESERVATIONS_PAGE_SIZE = 10;

export function MyReservationsPage() {
  const tr = useT();
  const [page, setPage] = useState(1);
  const [view, setView] = useState<'upcoming' | 'active' | 'history'>('upcoming');
  const reservationsQuery = useQuery({
    queryKey: [queryKeys.myReservations, view, page],
    queryFn: () => getMyReservations({ page, view, limit: MY_RESERVATIONS_PAGE_SIZE }),
    retry: false,
  });
  const reservationsPage = reservationsQuery.data;
  const reservations = reservationsPage?.items;
  if (reservationsQuery.error instanceof ApiError && reservationsQuery.error.status === 401) {
    return (
      <wa-card>
        <div className="wa-stack wa-gap-m wa-align-items-start">
          <h1>{tr('My reservations')}</h1>
          <p>{tr('Sign in to see the reservations belonging to your account.')}</p>
          <Link className="wa-button wa-brand wa-accent" to="/account">
            <wa-icon name="right-to-bracket"></wa-icon>
            <span>{tr('Sign in')}</span>
          </Link>
        </div>
      </wa-card>
    );
  }

  return (
    <div className="wa-stack wa-gap-xl">
      <PageHeader
        title={tr('My reservations')}
        description={tr('Only reservations belonging to your signed-in account are shown.')}
      />
      <div className="wa-cluster wa-gap-s" aria-label={tr('Reservation view')}>
        {(['upcoming', 'active', 'history'] as const).map((item) => (
          <button
            key={item}
            type="button"
            className={view === item ? 'wa-brand wa-accent' : 'wa-neutral wa-outlined'}
            aria-pressed={view === item}
            onClick={() => {
              setView(item);
              setPage(1);
            }}
          >
            {tr(item === 'upcoming' ? 'Upcoming' : item === 'active' ? 'In progress' : 'History')}
          </button>
        ))}
      </div>
      {reservationsQuery.isLoading && <LoadingPanel label={tr('Loading reservations…')} />}
      {reservationsQuery.isError && <ErrorPanel error={reservationsQuery.error} />}
      {reservations?.length === 0 && (
        <wa-callout variant="neutral">
          <wa-icon slot="icon" name="calendar-xmark"></wa-icon>
          {tr('No reservations found.')}
        </wa-callout>
      )}

      <div className="wa-stack wa-gap-m">
        {reservations?.map((reservation) => (
          <MyReservationCard key={reservation.id} reservation={reservation} />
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
