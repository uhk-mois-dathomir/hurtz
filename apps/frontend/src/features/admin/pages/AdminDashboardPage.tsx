import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { LoadingPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { getAdminDashboard, getAdminReservations } from '../api/admin.api';

const UPCOMING_PICKUP_COUNT = 5;
/** Rounding keeps the query key stable so the list is not refetched every render. */
const QUERY_WINDOW_MS = 60_000;

function roundToMinute(timestamp: number): number {
  return Math.floor(timestamp / QUERY_WINDOW_MS) * QUERY_WINDOW_MS;
}

export function AdminDashboardPage() {
  const tr = useT();
  const dashboardQuery = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: getAdminDashboard,
  });

  // Asking the server for the nearest future pick-ups, rather than filtering the
  // newest page client-side, keeps the list correct however large the table gets.
  const upcomingFilters = {
    status: 'CONFIRMED',
    startFrom: new Date(roundToMinute(Date.now())).toISOString(),
    order: 'ASC',
    limit: UPCOMING_PICKUP_COUNT,
  } as const;
  const reservationsQuery = useQuery({
    queryKey: ['admin-reservations', upcomingFilters],
    queryFn: () => getAdminReservations(upcomingFilters),
  });

  if (dashboardQuery.isPending) return <LoadingPanel label={tr('Loading dashboard…')} />;
  if (dashboardQuery.isError) {
    return (
      <ErrorPanel
        error={dashboardQuery.error}
        onRetry={() => void dashboardQuery.refetch()}
        isRetrying={dashboardQuery.isFetching}
      />
    );
  }

  const dashboard = dashboardQuery.data;
  const upcomingReservations = reservationsQuery.data?.items ?? [];

  return (
    <div className="wa-stack wa-gap-xl">
      <section className="wa-split">
        <div>
          <p className="eyebrow">{tr('Admin · Overview')}</p>
          <h1>{tr('Operations dashboard')}</h1>
          <p className="muted">
            {tr('Fleet state and reservation workload without loading full tables.')}
          </p>
          <p className="muted">
            {tr(
              'External AI assistants reach the same availability and booking services over MCP.',
            )}
          </p>
        </div>
        <div className="wa-cluster wa-gap-s">
          <Link className="wa-button wa-neutral wa-outlined" to="/admin/reservations">
            <wa-icon name="calendar-days"></wa-icon>
            <span>{tr('Reservations')}</span>
          </Link>
          <Link className="wa-button wa-neutral wa-outlined" to="/admin/overdue">
            <wa-icon name="clock"></wa-icon>
            <span>{tr('Overdue')}</span>
          </Link>
          <Link className="wa-button wa-brand wa-filled" to="/admin/fleet">
            <wa-icon name="car-side"></wa-icon>
            <span>{tr('Fleet')}</span>
          </Link>
        </div>
      </section>

      <section className="metric-grid" aria-label={tr('Operational metrics')}>
        <Metric
          icon="car-side"
          label={tr('Fleet')}
          value={dashboard.totalVehicles}
          note={`${dashboard.availableVehicles} ${tr('available')}`}
        />
        <Metric
          icon="calendar-check"
          label={tr('Active bookings')}
          value={dashboard.activeReservations}
          note={`${dashboard.todayPickups} ${tr('pick-ups today')}`}
        />
        <Metric
          icon="screwdriver-wrench"
          label={tr('Maintenance')}
          value={dashboard.maintenanceVehicles}
          note={`${dashboard.inactiveVehicles} ${tr('inactive')}`}
        />
        <Metric
          icon="coins"
          label={tr('Booked revenue')}
          value={formatMoney(dashboard.bookedRevenue, 'CZK')}
          note={`${dashboard.totalReservations} ${tr('reservations total')}`}
        />
      </section>

      <wa-card>
        <div slot="header" className="wa-split">
          <div>
            <p className="eyebrow">{tr('Next up')}</p>
            <h2>{tr('Upcoming pick-ups')}</h2>
          </div>
          <Link to="/admin/reservations">{tr('View all')}</Link>
        </div>

        {reservationsQuery.isError && (
          <ErrorPanel
            error={reservationsQuery.error}
            onRetry={() => void reservationsQuery.refetch()}
            isRetrying={reservationsQuery.isFetching}
          />
        )}

        {reservationsQuery.isPending ? (
          <LoadingPanel label={tr('Loading upcoming pick-ups…')} />
        ) : upcomingReservations.length === 0 ? (
          <p className="muted">{tr('No upcoming confirmed reservations.')}</p>
        ) : (
          <wa-scroller>
            <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
              <thead>
                <tr>
                  <th>{tr('Customer')}</th>
                  <th>{tr('Vehicle')}</th>
                  <th>{tr('Pick-up')}</th>
                  <th>{tr('Branch')}</th>
                </tr>
              </thead>
              <tbody>
                {upcomingReservations.map((reservation) => (
                  <tr key={reservation.id}>
                    <td>
                      <strong>{reservation.customerName}</strong>
                      <span className="cell-sub">{reservation.customerEmail}</span>
                    </td>
                    <td>
                      {reservation.vehicle.make} {reservation.vehicle.model}
                    </td>
                    <td>{formatDateTime(reservation.startAt)}</td>
                    <td>{reservation.vehicle.branchName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </wa-scroller>
        )}
      </wa-card>
    </div>
  );
}

interface MetricProps {
  readonly icon: string;
  readonly label: string;
  readonly value: string | number;
  readonly note: string;
}

function Metric({ icon, label, value, note }: MetricProps) {
  return (
    <wa-card appearance="filled-outlined">
      <div className="wa-stack wa-gap-3xs">
        <span className="muted wa-cluster wa-gap-2xs">
          <wa-icon name={icon}></wa-icon>
          {label}
        </span>
        <strong className="metric-value">{value}</strong>
        <small className="muted">{note}</small>
      </div>
    </wa-card>
  );
}
