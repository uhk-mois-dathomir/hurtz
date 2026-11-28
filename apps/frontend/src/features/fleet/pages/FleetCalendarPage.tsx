import { formText } from '../../../shared/utils/form-data';
import { queryKeys } from '../../../shared/api/query-keys';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../../shared/components/PageHeader';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { Pagination } from '../../../shared/components/Pagination';
import { useT } from '../../../shared/i18n/translate';
import { useLanguage } from '../../../shared/i18n/language';
import { formatDateTime, toDateTimeLocal } from '../../../shared/utils/date';
import { getFleetCalendar, type FleetQuery } from '../api/fleet.api';
import { getBranches } from '../../branches';

function today(): string {
  return toDateTimeLocal(new Date()).slice(0, 10);
}
function weekDays(start: string): Date[] {
  return Array.from({ length: 8 }, (_, index) => {
    const date = new Date(`${start}T00:00:00`);
    date.setDate(date.getDate() + index);
    return date;
  });
}
export function FleetCalendarPage() {
  const tr = useT();
  const { language } = useLanguage();
  const [start, setStart] = useState(today);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<FleetQuery>({});
  const days = weekDays(start);
  const startAt = days[0]?.toISOString() ?? new Date().toISOString();
  const endAt = days[7]?.toISOString() ?? startAt;
  const query = useQuery({
    queryKey: [queryKeys.fleetCalendar, startAt, filters, page],
    queryFn: () => getFleetCalendar({ ...filters, startAt, endAt, page, limit: 20 }),
  });
  const branches = useQuery({ queryKey: [queryKeys.branches], queryFn: getBranches });
  const moveWeek = (offset: number) => {
    const date = new Date(`${start}T12:00:00`);
    date.setDate(date.getDate() + offset);
    setStart(toDateTimeLocal(date).slice(0, 10));
  };
  return (
    <div className="wa-stack wa-gap-xl">
      <PageHeader
        title={tr('Fleet occupancy')}
        description={tr('Reservations, rentals and maintenance in a seven-day view.')}
      >
        <Link className="wa-button wa-neutral wa-outlined" to="/admin/fleet">
          {tr('Fleet')}
        </Link>
      </PageHeader>
      <wa-card>
        <form
          noValidate
          className="filter-form"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            setFilters({ query: formText(data, 'query').trim(), branch: formText(data, 'branch') });
            setPage(1);
          }}
        >
          <div className="filter-grid">
            <label>
              {tr('Search')}
              <input name="query" maxLength={120} placeholder={tr('Make, model, plate or VIN')} />
            </label>
            <label>
              {tr('Branch')}
              <select name="branch">
                <option value="">{tr('All')}</option>
                {branches.data?.map((branch) => (
                  <option key={branch.id} value={branch.name}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {tr('Week starting')}
              <input
                aria-label={tr('Week starting')}
                type="date"
                value={start}
                required
                onChange={(event) => {
                  if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setStart(event.target.value);
                }}
              />
            </label>
          </div>
          <div className="wa-cluster wa-gap-s">
            <button className="wa-brand wa-accent" type="submit">
              {tr('Apply filters')}
            </button>
            <button className="wa-neutral wa-outlined" type="button" onClick={() => moveWeek(-7)}>
              {tr('Previous week')}
            </button>
            <button
              className="wa-neutral wa-outlined"
              type="button"
              onClick={() => setStart(today())}
            >
              {tr('Today')}
            </button>
            <button className="wa-neutral wa-outlined" type="button" onClick={() => moveWeek(7)}>
              {tr('Next week')}
            </button>
          </div>
        </form>
      </wa-card>
      <div className="wa-cluster wa-gap-m">
        {(['RESERVATION', 'RENTAL', 'MAINTENANCE'] as const).map((kind) => (
          <span className={`calendar-legend calendar-${kind.toLowerCase()}`} key={kind}>
            {tr(kind)}
          </span>
        ))}
      </div>
      <QueryPanel
        isPending={query.isPending}
        error={query.error}
        loadingLabel={tr('Loading occupancy…')}
        onRetry={() => void query.refetch()}
      >
        {query.data?.items.length === 0 && (
          <wa-callout>{tr('No vehicles match these filters.')}</wa-callout>
        )}
        {query.data !== undefined && (
          <>
            <wa-scroller>
              <table className="data-table occupancy-table">
                <thead>
                  <tr>
                    <th>{tr('Vehicle')}</th>
                    {days.slice(0, 7).map((day) => (
                      <th key={day.toISOString()}>
                        {new Intl.DateTimeFormat(language === 'cs' ? 'cs-CZ' : 'en-GB', {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'numeric',
                        }).format(day)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {query.data.items.map((vehicle) => (
                    <tr key={vehicle.id}>
                      <th scope="row">
                        <Link to={`/admin/fleet/${vehicle.id}`}>
                          {vehicle.make} {vehicle.model}
                        </Link>
                        <span className="cell-sub">{vehicle.registrationPlate}</span>
                      </th>
                      {days.slice(0, 7).map((day, index) => (
                        <td key={day.toISOString()}>
                          {query.data.events
                            .filter(
                              (event) =>
                                event.vehicleId === vehicle.id &&
                                new Date(event.startAt) < (days[index + 1] ?? day) &&
                                new Date(event.endAt) > day,
                            )
                            .map((event) => (
                              <Link
                                key={event.id}
                                className={`calendar-event calendar-${event.kind.toLowerCase()}`}
                                title={`${event.label} · ${formatDateTime(event.startAt)} – ${formatDateTime(event.endAt)}`}
                                to={
                                  event.reservationId
                                    ? `/admin/reservations/${event.reservationId}`
                                    : `/admin/fleet/${vehicle.id}`
                                }
                              >
                                <strong>{tr(event.kind)}</strong>
                                <span>{event.label}</span>
                              </Link>
                            ))}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </wa-scroller>
            <Pagination {...query.data} onPageChange={setPage} />
          </>
        )}
      </QueryPanel>
    </div>
  );
}
