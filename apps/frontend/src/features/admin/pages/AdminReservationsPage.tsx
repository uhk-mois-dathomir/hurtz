import { queryKeys } from '../../../shared/api/query-keys';
import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { Pagination } from '../../../shared/components/Pagination';
import { PaymentStatusTag } from '../../../shared/components/PaymentStatusTag';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { StatusTag } from '../../../shared/components/StatusTag';
import { reservationStatusSchema, type Reservation } from '../../../shared/api/types';
import { formatDateTime, toDateTimeLocal } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import {
  ADMIN_RESERVATION_VIEWS,
  getAdminReservations,
  type AdminReservationFilters,
  type AdminReservationView,
} from '../api/admin.api';
import { PageHeader } from '../../../shared/components/PageHeader';
import { getOperationalState, OPERATIONAL_STATE_LABELS } from '../utils/operational-state';

const ADMIN_PAGE_SIZE = 25;

const VIEW_LABELS: Readonly<Record<AdminReservationView, string>> = {
  TODAY_PICKUPS: 'Today’s pick-ups',
  TODAY_RETURNS: 'Today’s returns',
  UNPAID: 'Unpaid',
  OVERDUE: 'Overdue',
  AWAITING_INSPECTION: 'Awaiting inspection',
};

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

const viewSchema = z.enum(ADMIN_RESERVATION_VIEWS);
const pageSchema = z.coerce.number().int().min(1);

/**
 * Filters live in the URL so a dashboard metric can link straight to its queue
 * and a filtered list survives a reload or a trip to the detail page and back.
 */
function readFilters(params: URLSearchParams): AdminReservationFilters {
  const optional = (name: string) => params.get(name) ?? undefined;
  const isoDate = (name: string) => {
    const value = params.get(name);
    return value !== null && Number.isFinite(Date.parse(value)) ? value : undefined;
  };
  return {
    view: viewSchema.safeParse(params.get('view')).data,
    status: reservationStatusSchema.safeParse(params.get('status')).data,
    query: optional('query'),
    startFrom: isoDate('startFrom'),
    startTo: isoDate('startTo'),
    customerUserId: z.uuid().safeParse(params.get('customerUserId')).data,
    page: pageSchema.safeParse(params.get('page')).data ?? 1,
  };
}

function writeFilters(filters: AdminReservationFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '' && !(name === 'page' && value === 1)) {
      params.set(name, String(value));
    }
  }
  return params;
}

function toFormValues(filters: AdminReservationFilters): FilterForm {
  return {
    status: filters.status ?? '',
    query: filters.query ?? '',
    startFrom: filters.startFrom === undefined ? '' : toDateTimeLocal(new Date(filters.startFrom)),
    startTo: filters.startTo === undefined ? '' : toDateTimeLocal(new Date(filters.startTo)),
  };
}

export function AdminReservationsPage() {
  const tr = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = readFilters(searchParams);
  const form = useForm<FilterForm>({
    resolver: zodResolver(filterSchema),
    values: toFormValues(filters),
  });

  const applyFilters = (next: AdminReservationFilters) => setSearchParams(writeFilters(next));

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
      >
        <Link className="wa-button wa-brand wa-accent" to="/admin/reservations/new">
          <wa-icon name="calendar-plus"></wa-icon>
          <span>{tr('New reservation')}</span>
        </Link>
      </PageHeader>

      <div className="wa-cluster wa-gap-xs" role="group" aria-label={tr('Quick filters')}>
        <button
          type="button"
          className={filters.view === undefined ? 'wa-brand wa-accent' : 'wa-neutral wa-outlined'}
          aria-pressed={filters.view === undefined}
          onClick={() => applyFilters({ ...filters, view: undefined, page: 1 })}
        >
          {tr('All')}
        </button>
        {ADMIN_RESERVATION_VIEWS.map((view) => (
          <button
            key={view}
            type="button"
            className={filters.view === view ? 'wa-brand wa-accent' : 'wa-neutral wa-outlined'}
            aria-pressed={filters.view === view}
            onClick={() => applyFilters({ ...filters, view, page: 1 })}
          >
            {tr(VIEW_LABELS[view])}
          </button>
        ))}
      </div>

      <wa-card>
        <form
          noValidate
          className="filter-form"
          onSubmit={(event) => {
            void form.handleSubmit((value) =>
              applyFilters({
                ...filters,
                status: value.status === '' ? undefined : value.status,
                query: value.query.trim() === '' ? undefined : value.query.trim(),
                startFrom:
                  value.startFrom === '' ? undefined : new Date(value.startFrom).toISOString(),
                startTo: value.startTo === '' ? undefined : new Date(value.startTo).toISOString(),
                page: 1,
              }),
            )(event);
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
          <div className="wa-cluster wa-gap-s">
            <button className="wa-brand wa-accent" type="submit">
              <wa-icon name="filter"></wa-icon>
              <span>{tr('Apply filters')}</span>
            </button>
            <button
              className="wa-neutral wa-outlined"
              type="button"
              onClick={() => setSearchParams(new URLSearchParams())}
            >
              <wa-icon name="filter-circle-xmark"></wa-icon>
              <span>{tr('Clear all filters')}</span>
            </button>
          </div>
        </form>
      </wa-card>

      {filters.customerUserId !== undefined && (
        <wa-callout variant="neutral">
          <wa-icon slot="icon" name="user"></wa-icon>
          {tr('Showing the reservations of one customer.')}{' '}
          <Link to={`/admin/customers/${filters.customerUserId}`}>{tr('Customer detail')}</Link>
        </wa-callout>
      )}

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
                  <th className="col-code">{tr('Reservation')}</th>
                  <th className="col-customer">{tr('Customer')}</th>
                  <th className="col-vehicle">{tr('Vehicle')}</th>
                  <th className="col-rental">{tr('Rental')}</th>
                  <th className="col-status">{tr('Status')}</th>
                  <th className="col-payment">{tr('Payment')}</th>
                  <th className="col-actions">{tr('Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {reservations?.map((reservation) => (
                  <ReservationRow key={reservation.id} reservation={reservation} />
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
              onPageChange={(next) => applyFilters({ ...filters, page: next })}
            />
          )}
        </section>
      </QueryPanel>
    </div>
  );
}

const ROW_ACTIONS = {
  AWAITING_PICKUP: { label: 'Hand over', icon: 'key', anchor: '#handover' },
  ON_RENTAL: { label: 'Take back', icon: 'flag-checkered', anchor: '#handover' },
  OVERDUE: { label: 'Take back', icon: 'flag-checkered', anchor: '#handover' },
  AWAITING_INSPECTION: {
    label: 'Inspect and close',
    icon: 'magnifying-glass',
    anchor: '#handover',
  },
} as const;

function ReservationRow({ reservation }: { readonly reservation: Reservation }) {
  const tr = useT();
  const state = getOperationalState(reservation);
  const detailPath = `/admin/reservations/${reservation.id}`;
  // Hand-over needs an odometer, fuel level and an inspection, so every action
  // opens the detail page at the right panel rather than acting from the list.
  const action =
    state !== 'CLOSED'
      ? ROW_ACTIONS[state]
      : reservation.balance.remainingAmount > 0
        ? { label: 'Collect payment', icon: 'receipt', anchor: '#billing' }
        : { label: 'Open', icon: 'arrow-right', anchor: '' };
  const isUnpaidOpenBooking =
    state === 'AWAITING_PICKUP' && reservation.balance.remainingAmount > 0;

  const isCancelledOrNoShow =
    reservation.status === 'CANCELLED' || reservation.status === 'NO_SHOW';
  const { balance } = reservation;

  return (
    <tr>
      <td className="col-code">
        <Link className="cell-code" to={detailPath}>
          <strong>{reservation.reservationNumber}</strong>
        </Link>
        {reservation.afterHoursReturnReportedAt !== null && reservation.returnAt === null && (
          <span className="cell-sub">
            {tr('Drop-off reported')} {formatDateTime(reservation.afterHoursReturnReportedAt)}
            {reservation.afterHoursReturnNotes && ` · ${reservation.afterHoursReturnNotes}`}
          </span>
        )}
      </td>
      <td className="col-customer">
        <strong className="cell-primary">{reservation.customerName}</strong>
        <span className="cell-sub cell-email" title={reservation.customerEmail}>
          {reservation.customerEmail}
        </span>
      </td>
      <td className="col-vehicle">
        <strong className="cell-primary">
          {reservation.vehicle.make} {reservation.vehicle.model}
        </strong>
      </td>
      <td className="col-rental">
        <span className="cell-primary">
          {formatDateTime(reservation.startAt)} · {reservation.pickupBranchNameSnapshot}
        </span>
        <span className="cell-sub">
          {tr('to')} {formatDateTime(reservation.endAt)} · {reservation.returnBranchNameSnapshot}
        </span>
      </td>
      <td className="col-status">
        <StatusTag status={reservation.status} />
        {state !== 'CLOSED' && (
          <span className="cell-sub">{tr(OPERATIONAL_STATE_LABELS[state])}</span>
        )}
      </td>
      <td className="col-payment">
        <PaymentStatusTag
          status={
            isCancelledOrNoShow && balance.paymentStatus === 'UNPAID'
              ? 'NOTHING_DUE'
              : balance.paymentStatus
          }
        />
        <span className="cell-sub cell-money">
          {tr('Price')}: {formatMoney(reservation.totalPrice, reservation.currency)}
        </span>
        {!isCancelledOrNoShow && balance.remainingAmount > 0 && (
          <span className="cell-sub cell-money cell-due">
            {tr('Remaining to pay')}: {formatMoney(balance.remainingAmount, reservation.currency)}
          </span>
        )}
        {balance.overpaidAmount > 0 && (
          <span className="cell-sub cell-money cell-overpaid">
            {tr('Overpayment to refund')}:{' '}
            {formatMoney(balance.overpaidAmount, reservation.currency)}
          </span>
        )}
      </td>
      <td className="col-actions">
        <div className="table-actions">
          <Link
            className={`wa-button ${state === 'CLOSED' ? 'wa-neutral wa-outlined' : 'wa-brand wa-accent'} wa-size-s`}
            to={detailPath + action.anchor}
          >
            <wa-icon name={action.icon}></wa-icon>
            <span>{tr(action.label)}</span>
          </Link>
          {isUnpaidOpenBooking && (
            <Link
              className="wa-button wa-neutral wa-outlined wa-size-s"
              to={`${detailPath}#billing`}
            >
              <wa-icon name="receipt"></wa-icon>
              <span>{tr('Collect payment')}</span>
            </Link>
          )}
        </div>
      </td>
    </tr>
  );
}
