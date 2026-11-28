import { queryKeys } from '../../../shared/api/query-keys';
import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';

import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { StatusTag } from '../../../shared/components/StatusTag';
import type { ReservationStatus } from '../../../shared/api/types';
import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { getAdminReservations, type AdminReservationFilters } from '../api/admin.api';
import { PageHeader } from '../../../shared/components/PageHeader';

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
    queryKey: [queryKeys.adminReservations, filters],
    queryFn: () => getAdminReservations({ ...filters, limit: ADMIN_PAGE_SIZE }),
  });
  const page = reservationsQuery.data;
  const reservations = page?.items;

  return (
    <div className="wa-stack wa-gap-xl">
      <PageHeader
        title={tr('Reservation management')}
        description={tr(
          'Search bookings, narrow the operational queue and close finished rentals.',
        )}
      />

      <wa-card>
        <form
          noValidate
          className="filter-form"
          onSubmit={(event) => {
            void form.handleSubmit((value) => setFilters({ ...toFilters(value), page: 1 }))(event);
          }}
        >
          <div className="filter-grid">
            <label>
              {tr('Search')}
              <input placeholder={tr('Customer, e-mail or vehicle')} {...form.register('query')} />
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
              <span className="field-error">
                {tr(form.formState.errors.startTo?.message ?? '')}
              </span>
            </label>
          </div>
          <button className="wa-brand wa-accent" type="submit">
            <wa-icon name="filter"></wa-icon>
            <span>{tr('Apply filters')}</span>
          </button>
        </form>
      </wa-card>

      <QueryPanel
        isPending={reservationsQuery.isPending}
        error={reservationsQuery.error}
        loadingLabel={tr('Loading reservations…')}
      >
        <section className="wa-stack wa-gap-m">
          <wa-scroller>
            <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
              <thead>
                <tr>
                  <th>{tr('Customer')}</th>
                  <th>{tr('Vehicle')}</th>
                  <th>{tr('Rental')}</th>
                  <th>{tr('Status')}</th>
                  <th>{tr('Price')}</th>
                  <th aria-label={tr('Actions')} />
                </tr>
              </thead>
              <tbody>
                {reservations?.map((reservation) => (
                  <tr key={reservation.id}>
                    <td>
                      <strong>{reservation.customerName}</strong>
                      <span className="cell-sub">{reservation.customerEmail}</span>
                    </td>
                    <td>
                      <strong>
                        {reservation.vehicle.make} {reservation.vehicle.model}
                      </strong>
                      <span className="cell-sub">{reservation.vehicle.branchName}</span>
                    </td>
                    <td>
                      {formatDateTime(reservation.startAt)}
                      <br />
                      <span className="cell-sub">
                        {tr('to')} {formatDateTime(reservation.endAt)}
                      </span>
                    </td>
                    <td>
                      <StatusTag status={reservation.status} />
                      {reservation.pickupAt !== null && reservation.returnAt === null && (
                        <span className="cell-sub">{tr('on rental')}</span>
                      )}
                    </td>
                    <td>{formatMoney(reservation.totalPrice, reservation.currency)}</td>
                    <td>
                      {/* Hand-over needs an odometer, fuel level and notes, so it happens
                      on the detail page rather than in a prompt. */}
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
          {reservations?.length === 0 && (
            <wa-callout variant="neutral">
              <wa-icon slot="icon" name="filter-circle-xmark"></wa-icon>
              {tr('No reservation matches the selected filters.')}
            </wa-callout>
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
