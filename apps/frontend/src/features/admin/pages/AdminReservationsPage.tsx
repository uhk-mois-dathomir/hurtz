import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';

import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import type { ReservationStatus } from '../../../shared/api/types';
import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { getAdminReservations, type AdminReservationFilters } from '../api/admin.api';

const ADMIN_PAGE_SIZE = 25;

const filterSchema = z
  .object({
    status: z.enum(['', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']),
    query: z.string().max(120),
    startFrom: z.string(),
    startTo: z.string(),
  })
  .superRefine((value, context) => {
    if (
      value.startFrom !== '' &&
      value.startTo !== '' &&
      new Date(value.startTo).getTime() < new Date(value.startFrom).getTime()
    ) {
      context.addIssue({
        code: 'custom',
        path: ['startTo'],
        message: 'End must not be before start',
      });
    }
  });

type FilterForm = z.infer<typeof filterSchema>;

function toFilters(value: FilterForm): AdminReservationFilters {
  return {
    status: value.status === '' ? undefined : (value.status satisfies ReservationStatus),
    query: value.query.trim() === '' ? undefined : value.query.trim(),
    startFrom: value.startFrom === '' ? undefined : new Date(value.startFrom).toISOString(),
    startTo: value.startTo === '' ? undefined : new Date(value.startTo).toISOString(),
  };
}

export function AdminReservationsPage() {
  const tr = useT();
  const [filters, setFilters] = useState<AdminReservationFilters>({ page: 1 });
  const form = useForm<FilterForm>({
    resolver: zodResolver(filterSchema),
    defaultValues: {
      status: '',
      query: '',
      startFrom: '',
      startTo: '',
    },
  });

  const reservationsQuery = useQuery({
    queryKey: ['admin-reservations', filters],
    queryFn: () => getAdminReservations({ ...filters, limit: ADMIN_PAGE_SIZE }),
  });
  const page = reservationsQuery.data;
  const reservations = page?.items;

  return (
    <div className="stack-lg">
      <section>
        <p className="eyebrow">{tr('Admin · Reservations')}</p>
        <h1>{tr('Reservation management')}</h1>
        <p className="muted">
          {tr('Search bookings, narrow the operational queue and close finished rentals.')}
        </p>
      </section>

      <form
        className="admin-filter-card"
        onSubmit={(event) => {
          void form.handleSubmit((value) => setFilters({ ...toFilters(value), page: 1 }))(event);
        }}
      >
        <label>
          {tr('Search')}
          <input placeholder="Customer, e-mail or vehicle" {...form.register('query')} />
        </label>
        <label>
          {tr('Status')}
          <select {...form.register('status')}>
            <option value="">{tr('All')}</option>
            <option value="CONFIRMED">{tr('Confirmed')}</option>
            <option value="COMPLETED">{tr('Completed')}</option>
            <option value="CANCELLED">{tr('Cancelled')}</option>
            <option value="NO_SHOW">{tr('No-show')}</option>
          </select>
        </label>
        <label>
          {tr('Pick-up from')}
          <input type="datetime-local" {...form.register('startFrom')} />
        </label>
        <label>
          {tr('Pick-up to')}
          <input type="datetime-local" {...form.register('startTo')} />
          <span className="field-error">{tr(form.formState.errors.startTo?.message ?? '')}</span>
        </label>
        <button className="button button-primary" type="submit">
          {tr('Apply filters')}
        </button>
      </form>

      <QueryPanel
        isPending={reservationsQuery.isPending}
        error={reservationsQuery.error}
        loadingLabel={tr('Loading reservations…')}
      >
        <section className="table-card stack-md">
          <table className="fleet-table">
            <thead>
              <tr>
                <th>{tr('Customer')}</th>
                <th>{tr('Vehicle')}</th>
                <th>{tr('Rental')}</th>
                <th>{tr('Status')}</th>
                <th>{tr('Price')}</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {reservations?.map((reservation) => (
                <tr key={reservation.id}>
                  <td>
                    <strong>{reservation.customerName}</strong>
                    <span>{reservation.customerEmail}</span>
                  </td>
                  <td>
                    <strong>
                      {reservation.vehicle.make} {reservation.vehicle.model}
                    </strong>
                    <span>{reservation.vehicle.branchName}</span>
                  </td>
                  <td>
                    {formatDateTime(reservation.startAt)}
                    <br />
                    <span>
                      {tr('to')} {formatDateTime(reservation.endAt)}
                    </span>
                  </td>
                  <td>
                    <span className={`status status-${reservation.status.toLowerCase()}`}>
                      {tr(reservation.status)}
                    </span>
                    {reservation.pickupAt !== null && reservation.returnAt === null && (
                      <>
                        <br />
                        <span className="muted">{tr('on rental')}</span>
                      </>
                    )}
                  </td>
                  <td>{formatMoney(reservation.totalPrice, reservation.currency)}</td>
                  <td>
                    {/* Hand-over needs an odometer, fuel level and notes, so it happens
                      on the detail page rather than in a prompt. */}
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
          {reservations?.length === 0 && (
            <div className="panel">{tr('No reservation matches the selected filters.')}</div>
          )}
          {page !== undefined && (
            <Pagination
              page={page.page}
              limit={page.limit}
              total={page.total}
              hasMore={page.hasMore}
              onPageChange={(next) => setFilters((current) => ({ ...current, page: next }))}
            />
          )}
        </section>
      </QueryPanel>
    </div>
  );
}
