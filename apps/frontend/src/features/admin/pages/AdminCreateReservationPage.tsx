import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { ApiError } from '../../../shared/api/http';
import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { queryKeys } from '../../../shared/api/query-keys';
import type { ReservationQuote, VehicleListItem } from '../../../shared/api/types';
import { BackLink } from '../../../shared/components/BackLink';
import { DriverReadinessList } from '../../../shared/components/DriverReadinessList';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { Interval } from '../../../shared/components/Interval';
import { PageHeader } from '../../../shared/components/PageHeader';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { defaultRentalInterval, formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { getBranches } from '../../branches';
import { quoteReservation } from '../../reservations/api/reservations.api';
import { createReservationForCustomer } from '../../reservations/api/reservation-admin.api';
import { searchAvailableVehicles } from '../../vehicles/api/vehicles.api';
import { getAdminCustomer, type AdminCustomerDetail } from '../api/admin.api';
import { CustomerPicker } from '../components/CustomerPicker';

const AVAILABLE_VEHICLE_LIMIT = 50;

const periodSchema = z
  .object({
    startAt: z.string().min(1, 'Pick-up is required'),
    endAt: z.string().min(1, 'Return is required'),
    returnBranchId: z.string(),
  })
  .superRefine((value, context) => {
    if (new Date(value.endAt).getTime() <= new Date(value.startAt).getTime()) {
      context.addIssue({ code: 'custom', path: ['endAt'], message: 'End must be after start' });
    }
  });

type PeriodForm = z.infer<typeof periodSchema>;

interface SearchedPeriod {
  readonly startAt: string;
  readonly endAt: string;
  readonly returnBranchId?: string;
}

/**
 * Phone or walk-in booking. Availability, pricing and the booking itself go
 * through the same endpoints and rules as a customer booking; only the account
 * the reservation belongs to is chosen by the rental office.
 */
export function AdminCreateReservationPage() {
  const tr = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const customerId = z.uuid().safeParse(searchParams.get('customerId')).data;
  const [period, setPeriod] = useState<SearchedPeriod>();
  const [vehicle, setVehicle] = useState<VehicleListItem>();

  const customerQuery = useQuery({
    queryKey: [queryKeys.adminCustomers, customerId],
    queryFn: () => getAdminCustomer(customerId ?? ''),
    enabled: customerId !== undefined,
  });
  const branchesQuery = useQuery({ queryKey: [queryKeys.branches], queryFn: getBranches });
  const fallback = defaultRentalInterval();
  const form = useForm<PeriodForm>({
    resolver: zodResolver(periodSchema),
    defaultValues: { startAt: fallback.startAt, endAt: fallback.endAt, returnBranchId: '' },
  });

  const vehiclesQuery = useQuery({
    queryKey: [queryKeys.vehicleAvailability, 'admin-booking', period],
    queryFn: () =>
      searchAvailableVehicles({
        startAt: period?.startAt ?? '',
        endAt: period?.endAt ?? '',
        limit: AVAILABLE_VEHICLE_LIMIT,
      }),
    enabled: period !== undefined,
  });

  const quoteMutation = useMutation({
    mutationFn: (selected: VehicleListItem) =>
      quoteReservation({
        vehicleId: selected.id,
        startAt: period?.startAt ?? '',
        endAt: period?.endAt ?? '',
        returnBranchId: period?.returnBranchId,
      }),
  });

  const createMutation = useMutation({
    mutationFn: (quote: ReservationQuote) =>
      createReservationForCustomer({
        customerUserId: customerId ?? '',
        vehicleId: quote.vehicle.id,
        startAt: quote.startAt,
        endAt: quote.endAt,
        pickupBranchId: quote.pickupBranchId,
        returnBranchId: quote.returnBranchId,
        quoteFingerprint: quote.fingerprint,
      }),
    onSuccess: async (reservation) => {
      await invalidateRentalData(queryClient);
      await navigate(`/admin/reservations/${reservation.id}#billing`);
    },
    onError: (error: Error) => {
      // The price or availability changed; staff must review a fresh quote.
      if (error instanceof ApiError && error.status === 409) quoteMutation.reset();
    },
  });

  const selectCustomer = (userId: string | undefined) => {
    const next = new URLSearchParams(searchParams);
    if (userId === undefined) next.delete('customerId');
    else next.set('customerId', userId);
    setSearchParams(next);
  };

  const searchVehicles = form.handleSubmit((value) => {
    setVehicle(undefined);
    quoteMutation.reset();
    createMutation.reset();
    setPeriod({
      startAt: new Date(value.startAt).toISOString(),
      endAt: new Date(value.endAt).toISOString(),
      returnBranchId: value.returnBranchId === '' ? undefined : value.returnBranchId,
    });
  });

  const quote = quoteMutation.data;
  const customer = customerQuery.data;

  return (
    <div className="wa-stack wa-gap-xl">
      <div className="wa-stack wa-gap-s">
        <BackLink to="/admin/reservations" label="Back to reservations" />
        <PageHeader
          title={tr('New reservation')}
          description={tr(
            'Book a car for a customer on the phone or at the counter. The same availability and pricing rules apply as online.',
          )}
        />
      </div>

      <wa-card>
        <h2 slot="header">{tr('1. Customer')}</h2>
        {customerId === undefined ? (
          <CustomerPicker onSelect={selectCustomer} />
        ) : (
          <QueryPanel
            isPending={customerQuery.isPending}
            error={customerQuery.error}
            loadingLabel={tr('Loading customer…')}
          >
            {customer !== undefined && (
              <SelectedCustomer customer={customer} onChange={() => selectCustomer(undefined)} />
            )}
          </QueryPanel>
        )}
      </wa-card>

      {customer !== undefined && (
        <wa-card>
          <h2 slot="header">{tr('2. Dates and branches')}</h2>
          <form
            noValidate
            className="wa-stack wa-gap-m"
            onSubmit={(event) => {
              void searchVehicles(event);
            }}
          >
            <div className="form-grid">
              <label>
                {tr('Pick-up')}
                <input type="datetime-local" {...form.register('startAt')} />
                <span className="field-error">
                  {tr(form.formState.errors.startAt?.message ?? '')}
                </span>
              </label>
              <label>
                {tr('Return')}
                <input type="datetime-local" {...form.register('endAt')} />
                <span className="field-error">
                  {tr(form.formState.errors.endAt?.message ?? '')}
                </span>
              </label>
              <label>
                {tr('Return branch')}
                <select {...form.register('returnBranchId')}>
                  <option value="">{tr('Same as pick-up')}</option>
                  {(branchesQuery.data ?? []).map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button className="wa-brand wa-accent wa-align-self-start" type="submit">
              <wa-icon name="magnifying-glass"></wa-icon>
              <span>{tr('Find available cars')}</span>
            </button>
          </form>
        </wa-card>
      )}

      {customer !== undefined && period !== undefined && (
        <wa-card>
          <h2 slot="header">{tr('3. Vehicle and price')}</h2>
          <QueryPanel
            isPending={vehiclesQuery.isPending}
            error={vehiclesQuery.error}
            loadingLabel={tr('Loading available cars…')}
          >
            {vehiclesQuery.data?.items.length === 0 ? (
              <p className="muted">{tr('No car is available for the selected period.')}</p>
            ) : (
              <div className="wa-stack wa-gap-m">
                <label>
                  {tr('Vehicle')}
                  <select
                    value={vehicle?.id ?? ''}
                    onChange={(event) => {
                      const selected = vehiclesQuery.data?.items.find(
                        (item) => item.id === event.target.value,
                      );
                      setVehicle(selected);
                      createMutation.reset();
                      if (selected === undefined) quoteMutation.reset();
                      else quoteMutation.mutate(selected);
                    }}
                  >
                    <option value="">{tr('Choose a car')}</option>
                    {vehiclesQuery.data?.items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.make} {item.model} · {item.branchName} ·{' '}
                        {formatMoney(item.dailyRate, item.currency)} {tr('/ day')}
                      </option>
                    ))}
                  </select>
                </label>
                {quoteMutation.isPending && <p className="muted">{tr('Checking price…')}</p>}
                {quoteMutation.isError && <ErrorPanel error={quoteMutation.error} />}
                {quote !== undefined && vehicle !== undefined && (
                  <dl className="spec-grid">
                    <div>
                      <dt className="muted">{tr('Rental period')}</dt>
                      <dd>
                        <Interval
                          from={formatDateTime(quote.startAt)}
                          to={formatDateTime(quote.endAt)}
                        />{' '}
                        · {quote.rentalDays} {tr(quote.rentalDays === 1 ? 'day' : 'days')}
                      </dd>
                    </div>
                    <div>
                      <dt className="muted">{tr('Branches')}</dt>
                      <dd>
                        <Interval from={quote.pickupBranchName} to={quote.returnBranchName} />
                      </dd>
                    </div>
                    <div>
                      <dt className="muted">{tr('Total')}</dt>
                      <dd className="price-large">
                        {formatMoney(quote.totalPrice, quote.currency)}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            )}
          </QueryPanel>
        </wa-card>
      )}

      {customer !== undefined && quote !== undefined && (
        <wa-card>
          <h2 slot="header">{tr('4. Confirm')}</h2>
          <div className="wa-stack wa-gap-m">
            <p className="muted">
              {tr(
                'The reservation is created for the customer above. Record the payment on the next page if they pay right away.',
              )}
            </p>
            {createMutation.isError && <ErrorPanel error={createMutation.error} />}
            <button
              className="wa-brand wa-accent wa-align-self-start"
              type="button"
              disabled={createMutation.isPending}
              onClick={() => createMutation.mutate(quote)}
            >
              <wa-icon name="circle-check"></wa-icon>
              <span>
                {createMutation.isPending
                  ? tr('Creating reservation…')
                  : `${tr('Create reservation for')} ${formatMoney(quote.totalPrice, quote.currency)}`}
              </span>
            </button>
          </div>
        </wa-card>
      )}
    </div>
  );
}

interface SelectedCustomerProps {
  readonly customer: AdminCustomerDetail;
  readonly onChange: () => void;
}

function SelectedCustomer({ customer, onChange }: SelectedCustomerProps) {
  const tr = useT();
  return (
    <div className="wa-stack wa-gap-m">
      <div className="wa-split">
        <div>
          <strong>{customer.fullName}</strong>
          <p className="muted">
            {customer.email}
            {customer.phone !== null && ` · ${customer.phone}`}
          </p>
        </div>
        <div className="wa-cluster wa-gap-s">
          <Link to={`/admin/customers/${customer.userId}`}>{tr('Customer detail')}</Link>
          <button className="wa-neutral wa-outlined" type="button" onClick={onChange}>
            {tr('Change customer')}
          </button>
        </div>
      </div>
      {!customer.readiness.isReady && (
        <wa-callout variant="warning">
          <wa-icon slot="icon" name="id-card"></wa-icon>
          {tr(
            'The driver profile is incomplete. The booking can be made, but the car can only be handed over once the licence details are complete.',
          )}
        </wa-callout>
      )}
      <DriverReadinessList checks={customer.readiness.checks} />
    </div>
  );
}
