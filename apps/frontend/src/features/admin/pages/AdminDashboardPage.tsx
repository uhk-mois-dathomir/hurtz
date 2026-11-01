import { ErrorPanel } from '../../../shared/components/ErrorPanel';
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

  if (dashboardQuery.isPending) {
    return <div className="panel">{tr('Loading dashboard…')}</div>;
  }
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
    <div className="stack-lg">
      <section className="admin-heading">
        <div>
          <p className="eyebrow">{tr('Admin · Overview')}</p>
          <h1>{tr('Operations dashboard')}</h1>
          <p className="muted">
            {tr('Fleet state and reservation workload without loading full tables.')}
          </p>
          <p className="scope-note">
            {tr(
              'External AI assistants reach the same availability and booking services over MCP.',
            )}
          </p>
        </div>
        <div className="card-actions">
          <Link className="button button-secondary" to="/admin/reservations">
            {tr('Reservations')}
          </Link>
          <Link className="button button-secondary" to="/admin/overdue">
            {tr('Overdue')}
          </Link>
          <Link className="button button-primary" to="/admin/fleet">
            {tr('Fleet')}
          </Link>
        </div>
      </section>

      <section className="dashboard-grid" aria-label={tr('Operational metrics')}>
        <article className="metric-card">
          <span>{tr('Fleet')}</span>
          <strong>{dashboard.totalVehicles}</strong>
          <small>
            {dashboard.availableVehicles} {tr('available')}
          </small>
        </article>
        <article className="metric-card">
          <span>{tr('Active bookings')}</span>
          <strong>{dashboard.activeReservations}</strong>
          <small>
            {dashboard.todayPickups} {tr('pick-ups today')}
          </small>
        </article>
        <article className="metric-card">
          <span>{tr('Maintenance')}</span>
          <strong>{dashboard.maintenanceVehicles}</strong>
          <small>
            {dashboard.inactiveVehicles} {tr('inactive')}
          </small>
        </article>
        <article className="metric-card">
          <span>{tr('Booked revenue')}</span>
          <strong>{formatMoney(dashboard.bookedRevenue, 'CZK')}</strong>
          <small>
            {dashboard.totalReservations} {tr('reservations total')}
          </small>
        </article>
      </section>

      <section className="table-card">
        <div className="section-heading">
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
          <div className="panel" role="status">
            {tr('Loading upcoming pick-ups…')}
          </div>
        ) : upcomingReservations.length === 0 ? (
          <div className="panel">{tr('No upcoming confirmed reservations.')}</div>
        ) : (
          <table className="fleet-table">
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
                    <span>{reservation.customerEmail}</span>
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
        )}
      </section>
    </div>
  );
}
