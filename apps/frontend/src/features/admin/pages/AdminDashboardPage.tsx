import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { formatDateTime } from '../../../shared/utils/date';
import { getAdminDashboard, getAdminReservations } from '../api/admin.api';

export function AdminDashboardPage() {
  const dashboardQuery = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: getAdminDashboard,
  });

  const reservationsQuery = useQuery({
    queryKey: ['admin-reservations', { status: 'CONFIRMED' }],
    queryFn: () => getAdminReservations({ status: 'CONFIRMED' }),
  });

  if (dashboardQuery.isLoading) {
    return <div className="panel">Loading dashboard…</div>;
  }
  if (dashboardQuery.isError) {
    return <div className="error-panel">{dashboardQuery.error.message}</div>;
  }

  const dashboard = dashboardQuery.data;
  const upcomingReservations = (reservationsQuery.data ?? [])
    .filter((reservation) => new Date(reservation.startAt).getTime() >= Date.now())
    .sort(
      (first, second) =>
        new Date(first.startAt).getTime() - new Date(second.startAt).getTime(),
    )
    .slice(0, 5);

  return (
    <div className="stack-lg">
      <section className="admin-heading">
        <div>
          <p className="eyebrow">Admin · Overview</p>
          <h1>Operations dashboard</h1>
          <p className="muted">
            Fleet state and reservation workload without loading full tables.
          </p>
        </div>
        <div className="card-actions">
          <Link className="button button-secondary" to="/admin/reservations">
            Reservations
          </Link>
          <Link className="button button-primary" to="/admin/fleet">
            Fleet
          </Link>
        </div>
      </section>

      <section className="dashboard-grid" aria-label="Operational metrics">
        <article className="metric-card">
          <span>Fleet</span>
          <strong>{dashboard.totalVehicles}</strong>
          <small>{dashboard.availableVehicles} available</small>
        </article>
        <article className="metric-card">
          <span>Active bookings</span>
          <strong>{dashboard.activeReservations}</strong>
          <small>{dashboard.todayPickups} pick-ups today</small>
        </article>
        <article className="metric-card">
          <span>Maintenance</span>
          <strong>{dashboard.maintenanceVehicles}</strong>
          <small>{dashboard.inactiveVehicles} inactive</small>
        </article>
        <article className="metric-card">
          <span>Booked revenue</span>
          <strong>{dashboard.bookedRevenue.toLocaleString('cs-CZ')} Kč</strong>
          <small>{dashboard.totalReservations} reservations total</small>
        </article>
      </section>

      <section className="table-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Next up</p>
            <h2>Upcoming pick-ups</h2>
          </div>
          <Link to="/admin/reservations">View all</Link>
        </div>

        {reservationsQuery.isError && (
          <div className="error-panel">{reservationsQuery.error.message}</div>
        )}

        {upcomingReservations.length === 0 ? (
          <div className="panel">No upcoming confirmed reservations.</div>
        ) : (
          <table className="fleet-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Vehicle</th>
                <th>Pick-up</th>
                <th>Branch</th>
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
