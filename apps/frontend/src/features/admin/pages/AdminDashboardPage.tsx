import { queryKeys } from '../../../shared/api/query-keys';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { LoadingPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { getAdminDashboard, getAdminReservations } from '../api/admin.api';
import { PageHeader } from '../../../shared/components/PageHeader';

const UPCOMING_PICKUP_COUNT = 5;
/** Rounding keeps the query key stable so the list is not refetched every render. */
const QUERY_WINDOW_MS = 60_000;

function roundToMinute(timestamp: number): number {
  return Math.floor(timestamp / QUERY_WINDOW_MS) * QUERY_WINDOW_MS;
}

export function AdminDashboardPage() {
  const tr = useT();
  const dashboardQuery = useQuery({
    queryKey: [queryKeys.adminDashboard],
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
    queryKey: [queryKeys.adminReservations, upcomingFilters],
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
      <PageHeader
        title={tr('Operations dashboard')}
        description={tr('Fleet state and reservation workload without loading full tables.')}
      >
        <Link className="wa-button wa-neutral wa-outlined" to="/admin/reservations">
          <wa-icon name="calendar-days"></wa-icon>
          <span>{tr('Reservations')}</span>
        </Link>
        <Link className="wa-button wa-neutral wa-outlined" to="/admin/reservations/new">
          <wa-icon name="calendar-plus"></wa-icon>
          <span>{tr('New reservation')}</span>
        </Link>
        <Link className="wa-button wa-brand wa-accent" to="/admin/fleet">
          <wa-icon name="car-side"></wa-icon>
          <span>{tr('Fleet')}</span>
        </Link>
      </PageHeader>

      {dashboard.awaitingInspection > 0 && (
        <wa-callout variant="warning">
          <wa-icon slot="icon" name="key"></wa-icon>
          <div className="wa-split">
            <span>
              <strong>{dashboard.awaitingInspection}</strong>{' '}
              {tr('after-hours drop-offs are waiting for a staff inspection.')}
            </span>
            <Link to="/admin/reservations?view=AWAITING_INSPECTION">{tr('Inspect now')}</Link>
          </div>
        </wa-callout>
      )}

      <section className="metric-grid" aria-label={tr('Today')}>
        <Link className="metric-link" to="/admin/reservations?view=TODAY_PICKUPS">
          <Metric
            icon="key"
            label={tr('Today’s pick-ups')}
            value={dashboard.todayPickups}
            note={tr('View all')}
          />
        </Link>
        <Link className="metric-link" to="/admin/reservations?view=TODAY_RETURNS">
          <Metric
            icon="flag-checkered"
            label={tr('Today’s returns')}
            value={dashboard.todayReturns}
            note={tr('View all')}
          />
        </Link>
        <Link className="metric-link" to="/admin/reservations?view=OVERDUE">
          <Metric
            icon="clock"
            label={tr('Overdue')}
            value={dashboard.overdueRentals}
            note={tr('View all')}
          />
        </Link>
        <Link className="metric-link" to="/admin/reservations?view=UNPAID">
          <Metric
            icon="receipt"
            label={tr('Unpaid rentals')}
            value={dashboard.unpaidReservations}
            note={tr('View all')}
          />
        </Link>
        <Link className="metric-link" to="/admin/reservations?view=AWAITING_INSPECTION">
          <Metric
            icon="magnifying-glass"
            label={tr('Awaiting inspection')}
            value={dashboard.awaitingInspection}
            note={tr('View all')}
            isHighlighted={dashboard.awaitingInspection > 0}
          />
        </Link>
      </section>
      <wa-card>
        <div className="wa-split" slot="header">
          <h2>{tr('Fleet utilization')}</h2>
          <Link to="/admin/calendar">{tr('View occupancy')}</Link>
        </div>
        <div className="wa-cluster wa-gap-l">
          {[
            ['AVAILABLE', dashboard.availableVehicles],
            ['RENTED', dashboard.rentedVehicles],
            ['MAINTENANCE', dashboard.maintenanceVehicles],
            ['INACTIVE', dashboard.inactiveVehicles],
          ].map(([status, count]) => (
            <div key={status}>
              <strong className="metric-value">{count}</strong>
              <span className="muted">{tr(String(status))}</span>
            </div>
          ))}
        </div>
        <wa-progress-bar
          value={
            dashboard.totalVehicles === 0
              ? 0
              : (dashboard.rentedVehicles / dashboard.totalVehicles) * 100
          }
          label={tr('Fleet utilization')}
        ></wa-progress-bar>
      </wa-card>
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

      <div className="wa-grid wa-gap-l operations-grid">
        <wa-card>
          <h2 slot="header">{tr('Upcoming returns')}</h2>
          <div className="wa-stack wa-gap-m">
            {dashboard.upcomingReturns.length === 0 && (
              <p className="muted">{tr('No upcoming returns.')}</p>
            )}
            {dashboard.upcomingReturns.map((reservation) => (
              <Link
                className="task-link"
                key={reservation.id}
                to={`/admin/reservations/${reservation.id}`}
              >
                <strong>
                  {reservation.vehicle.make} {reservation.vehicle.model}
                </strong>
                <span className="muted">
                  {reservation.afterHoursReturnReportedAt && (
                    <strong>
                      {tr('Drop-off reported · awaiting inspection')} ·{' '}
                      {formatDateTime(reservation.afterHoursReturnReportedAt)}
                      <br />
                    </strong>
                  )}
                  {formatDateTime(reservation.endAt)} · {reservation.returnBranchNameSnapshot}
                </span>
              </Link>
            ))}
          </div>
        </wa-card>
        <wa-card>
          <h2 slot="header">{tr('Upcoming maintenance')}</h2>
          <div className="wa-stack wa-gap-m">
            {dashboard.upcomingMaintenance.length === 0 && (
              <p className="muted">{tr('No upcoming maintenance.')}</p>
            )}
            {dashboard.upcomingMaintenance.map((block) => (
              <Link className="task-link" key={block.id} to={`/admin/fleet/${block.vehicleId}`}>
                <strong>{block.reason}</strong>
                <span className="muted">
                  {formatDateTime(block.startAt)} – {formatDateTime(block.endAt)}
                </span>
              </Link>
            ))}
          </div>
        </wa-card>
      </div>
      <wa-card>
        <div slot="header" className="wa-split">
          <h2>{tr('Upcoming pick-ups')}</h2>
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
                      <Link to={`/admin/reservations/${reservation.id}`}>
                        {reservation.vehicle.make} {reservation.vehicle.model}
                      </Link>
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
  readonly isHighlighted?: boolean;
}

function Metric({ icon, label, value, note, isHighlighted = false }: MetricProps) {
  return (
    <wa-card
      appearance="filled-outlined"
      className={isHighlighted ? 'metric-attention' : undefined}
    >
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
