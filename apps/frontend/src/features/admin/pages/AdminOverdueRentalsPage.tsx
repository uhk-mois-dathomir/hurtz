import { queryKeys } from '../../../shared/api/query-keys';
import { useT } from '../../../shared/i18n/translate';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { getOverdueRentals } from '../api/admin.api';
import { PageHeader } from '../../../shared/components/PageHeader';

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
    queryKey: [queryKeys.adminOverdueRentals, page],
    queryFn: () => getOverdueRentals({ page, limit: OVERDUE_PAGE_SIZE }),
  });
  const overduePage = overdueQuery.data;
  // Recomputed on every render from the fetched rows: no state to keep in sync.
  const now = Date.now();

  return (
    <div className="wa-stack wa-gap-xl">
      <PageHeader
        title={tr('Overdue rentals')}
        description={tr(
          'Cars that were picked up and should already have been returned. Close a rental from its reservation detail.',
        )}
      />

      <QueryPanel
        isPending={overdueQuery.isPending}
        error={overdueQuery.error}
        loadingLabel={tr('Loading overdue rentals…')}
      >
        <section className="wa-stack wa-gap-m">
          {overduePage?.items.length === 0 ? (
            <wa-callout variant="success">
              <wa-icon slot="icon" name="circle-check"></wa-icon>
              {tr('No rental is overdue.')}
            </wa-callout>
          ) : (
            <wa-scroller>
              <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
                <thead>
                  <tr>
                    <th>{tr('Customer')}</th>
                    <th>{tr('Vehicle')}</th>
                    <th>{tr('Due back')}</th>
                    <th>{tr('Overdue by')}</th>
                    <th>{tr('Picked up')}</th>
                    <th aria-label={tr('Actions')} />
                  </tr>
                </thead>
                <tbody>
                  {overduePage?.items.map((reservation) => (
                    <tr key={reservation.id}>
                      <td>
                        <strong>{reservation.customerName}</strong>
                        <span className="cell-sub">{reservation.customerEmail}</span>
                      </td>
                      <td>
                        <strong>
                          {reservation.vehicle.make} {reservation.vehicle.model}
                        </strong>
                        <span className="cell-sub">{reservation.returnBranchNameSnapshot}</span>
                      </td>
                      <td>
                        {formatDateTime(reservation.endAt)}
                        {reservation.afterHoursReturnReportedAt && (
                          <span className="cell-sub">
                            {tr('Drop-off reported · awaiting inspection')}
                          </span>
                        )}
                      </td>
                      <td>
                        <wa-tag variant="danger" appearance="filled" size="s" pill>
                          {describeDelay(reservation.endAt, now)}
                        </wa-tag>
                      </td>
                      <td>
                        {reservation.pickupAt === null
                          ? EMPTY_VALUE
                          : formatDateTime(reservation.pickupAt)}
                      </td>
                      <td>
                        <Link
                          className="wa-button wa-neutral wa-outlined"
                          to={`/admin/reservations/${reservation.id}`}
                        >
                          {tr('Open')}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </wa-scroller>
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
