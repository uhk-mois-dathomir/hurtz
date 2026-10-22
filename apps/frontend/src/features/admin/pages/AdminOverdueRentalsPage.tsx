import { useT } from '../../../shared/i18n/translate';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';
import { getOverdueRentals } from '../api/admin.api';

const OVERDUE_PAGE_SIZE = 25;
const MILLISECONDS_PER_HOUR = 3_600_000;

function describeDelay(endAt: string, now: number): string {
  const hours = Math.floor((now - new Date(endAt).getTime()) / MILLISECONDS_PER_HOUR);
  if (hours < 24) return `${hours} h`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

export function AdminOverdueRentalsPage() {
  const tr = useT();
  const [page, setPage] = useState(1);
  const overdueQuery = useQuery({
    queryKey: ['admin-overdue-rentals', page],
    queryFn: () => getOverdueRentals({ page, limit: OVERDUE_PAGE_SIZE }),
  });
  const overduePage = overdueQuery.data;
  // Recomputed on every render from the fetched rows: no state to keep in sync.
  const now = Date.now();

  return (
    <div className="stack-lg">
      <section className="admin-heading">
        <div>
          <p className="eyebrow">{tr('Admin · Operations')}</p>
          <h1>{tr('Overdue rentals')}</h1>
          <p className="muted">
            {tr(
              'Cars that were picked up and should already have been returned. Close a rental from its reservation detail.',
            )}
          </p>
        </div>
      </section>

      <QueryPanel
        isPending={overdueQuery.isPending}
        error={overdueQuery.error}
        loadingLabel={tr('Loading overdue rentals…')}
      >
        <section className="table-card stack-md">
          {overduePage?.items.length === 0 ? (
            <div className="panel">{tr('No rental is overdue.')}</div>
          ) : (
            <table className="fleet-table">
              <thead>
                <tr>
                  <th>{tr('Customer')}</th>
                  <th>{tr('Vehicle')}</th>
                  <th>{tr('Due back')}</th>
                  <th>{tr('Overdue by')}</th>
                  <th>{tr('Picked up')}</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {overduePage?.items.map((reservation) => (
                  <tr key={reservation.id}>
                    <td>
                      <strong>{reservation.customerName}</strong>
                      <span>{reservation.customerEmail}</span>
                    </td>
                    <td>
                      <strong>
                        {reservation.vehicle.make} {reservation.vehicle.model}
                      </strong>
                      <span>{reservation.returnBranchNameSnapshot}</span>
                    </td>
                    <td>{formatDateTime(reservation.endAt)}</td>
                    <td>{describeDelay(reservation.endAt, now)}</td>
                    <td>
                      {reservation.pickupAt === null ? '—' : formatDateTime(reservation.pickupAt)}
                    </td>
                    <td>
                      <Link
                        className="button button-secondary"
                        to={`/admin/reservations/${reservation.id}`}
                      >
                        {tr('Open')}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {overduePage !== undefined && (
            <Pagination
              page={overduePage.page}
              limit={overduePage.limit}
              total={overduePage.total}
              hasMore={overduePage.hasMore}
              onPageChange={setPage}
            />
          )}
        </section>
      </QueryPanel>
    </div>
  );
}
