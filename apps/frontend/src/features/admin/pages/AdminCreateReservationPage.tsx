import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { ApiError } from '../../../shared/api/http';
import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { queryKeys } from '../../../shared/api/query-keys';
import type {
  FuelType,
  ReservationQuote,
  Transmission,
  VehicleCategory,
  VehicleListItem,
} from '../../../shared/api/types';
import { BackLink } from '../../../shared/components/BackLink';
import { DriverReadinessList } from '../../../shared/components/DriverReadinessList';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { Interval } from '../../../shared/components/Interval';
import { PageHeader } from '../../../shared/components/PageHeader';
import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { defaultRentalInterval, formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { getBranches } from '../../branches';
import { getCustomerDriverReadiness } from '../../customers/api/customers.api';
import { createReservationForCustomer } from '../../reservations/api/reservation-admin.api';
import { quoteReservation } from '../../reservations/api/reservations.api';
import { searchAvailableVehicles } from '../../vehicles/api/vehicles.api';
import { VehicleThumbnail } from '../../vehicles/components/VehicleThumbnail';
import type { VehicleSort } from '../../vehicles/schemas/vehicle-sort';
import { getAdminCustomer, type AdminCustomerDetail } from '../api/admin.api';
import { AdminCustomerProfileForm } from '../components/AdminCustomerProfileForm';
import { CustomerPicker } from '../components/CustomerPicker';

const AVAILABLE_PAGE_SIZE = 12;

const periodSchema = z
  .object({
    startAt: z.string().min(1, 'Pick-up is required'),
    endAt: z.string().min(1, 'Return is required'),
    pickupBranch: z.string(),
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
  readonly pickupBranch?: string;
  readonly returnBranchId?: string;
}

interface VehicleFiltersState {
  readonly query: string;
  readonly category: VehicleCategory | '';
  readonly transmission: Transmission | '';
  readonly fuelType: FuelType | '';
  readonly seats: string;
  readonly maxDailyRate: string;
  readonly maxTotalPrice: string;
  readonly sort: VehicleSort;
}

const DEFAULT_VEHICLE_FILTERS: VehicleFiltersState = {
  query: '',
  category: '',
  transmission: '',
  fuelType: '',
  seats: '',
  maxDailyRate: '',
  maxTotalPrice: '',
  sort: 'PRICE_ASC',
};

interface BoundQuote {
  readonly customerId: string;
  readonly vehicleId: string;
  readonly startAt: string;
  readonly endAt: string;
  readonly returnBranchId?: string;
  readonly idempotencyKey: string;
  readonly quote: ReservationQuote;
}

function estimateDays(startAt: string, endAt: string): number {
  const diffMs = new Date(endAt).getTime() - new Date(startAt).getTime();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 1;
  return Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
}

function newIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `admin-res-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Phone or walk-in booking. Availability, pricing and the booking itself go
 * through the same endpoints and rules as a customer booking; staff pick or
 * register the customer, filter available cars with photos and confirm a bound quote.
 */
export function AdminCreateReservationPage() {
  const tr = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const customerId = z.uuid().safeParse(searchParams.get('customerId')).data;

  const [period, setPeriod] = useState<SearchedPeriod>();
  const [vehiclePage, setVehiclePage] = useState(1);
  const [vehicleFilters, setVehicleFilters] =
    useState<VehicleFiltersState>(DEFAULT_VEHICLE_FILTERS);
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleListItem>();
  const [boundQuote, setBoundQuote] = useState<BoundQuote>();
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const quoteRequestSeqRef = useRef(0);

  const customerQuery = useQuery({
    queryKey: [queryKeys.adminCustomers, customerId],
    queryFn: () => getAdminCustomer(customerId ?? ''),
    enabled: customerId !== undefined,
  });
  const branchesQuery = useQuery({ queryKey: [queryKeys.branches], queryFn: getBranches });

  const fallback = defaultRentalInterval();
  const form = useForm<PeriodForm>({
    resolver: zodResolver(periodSchema),
    defaultValues: {
      startAt: fallback.startAt,
      endAt: fallback.endAt,
      pickupBranch: '',
      returnBranchId: '',
    },
  });

  const watchedPeriod = useWatch({ control: form.control });

  const isPeriodDraftDirty =
    period !== undefined &&
    (watchedPeriod.startAt === undefined ||
      watchedPeriod.endAt === undefined ||
      Number.isNaN(Date.parse(watchedPeriod.startAt)) ||
      Number.isNaN(Date.parse(watchedPeriod.endAt)) ||
      new Date(watchedPeriod.startAt).toISOString() !== period.startAt ||
      new Date(watchedPeriod.endAt).toISOString() !== period.endAt ||
      (watchedPeriod.pickupBranch || undefined) !== period.pickupBranch ||
      (watchedPeriod.returnBranchId || undefined) !== period.returnBranchId);

  const invalidateSelection = () => {
    quoteRequestSeqRef.current += 1;
    setSelectedVehicle(undefined);
    setBoundQuote(undefined);
    setConflictNotice(null);
    quoteMutation.reset();
    createMutation.reset();
  };

  const parsedSeats = vehicleFilters.seats.trim() === '' ? undefined : Number(vehicleFilters.seats);
  const parsedMaxDaily =
    vehicleFilters.maxDailyRate.trim() === '' ? undefined : Number(vehicleFilters.maxDailyRate);
  const parsedMaxTotal =
    vehicleFilters.maxTotalPrice.trim() === '' ? undefined : Number(vehicleFilters.maxTotalPrice);

  const vehiclesQuery = useQuery({
    queryKey: [queryKeys.vehicleAvailability, 'admin-booking', period, vehicleFilters, vehiclePage],
    queryFn: () =>
      searchAvailableVehicles({
        startAt: period?.startAt ?? '',
        endAt: period?.endAt ?? '',
        branch: period?.pickupBranch,
        query: vehicleFilters.query.trim() || undefined,
        category: vehicleFilters.category || undefined,
        transmission: vehicleFilters.transmission || undefined,
        fuelType: vehicleFilters.fuelType || undefined,
        seats:
          parsedSeats !== undefined && Number.isInteger(parsedSeats) && parsedSeats >= 1
            ? parsedSeats
            : undefined,
        maxDailyRate:
          parsedMaxDaily !== undefined && Number.isFinite(parsedMaxDaily) && parsedMaxDaily >= 0
            ? parsedMaxDaily
            : undefined,
        maxTotalPrice:
          parsedMaxTotal !== undefined && Number.isFinite(parsedMaxTotal) && parsedMaxTotal >= 0
            ? parsedMaxTotal
            : undefined,
        sort: vehicleFilters.sort,
        page: vehiclePage,
        limit: AVAILABLE_PAGE_SIZE,
      }),
    enabled: period !== undefined,
  });

  const quoteMutation = useMutation({
    mutationFn: async (params: {
      readonly requestId: number;
      readonly customerId: string;
      readonly vehicle: VehicleListItem;
      readonly period: SearchedPeriod;
    }) => {
      const quote = await quoteReservation({
        vehicleId: params.vehicle.id,
        startAt: params.period.startAt,
        endAt: params.period.endAt,
        returnBranchId: params.period.returnBranchId,
      });
      return { ...params, quote };
    },
    onSuccess: (result) => {
      // Ignore stale out-of-order quote responses if the user already changed selection.
      if (result.requestId !== quoteRequestSeqRef.current) return;
      setBoundQuote({
        customerId: result.customerId,
        vehicleId: result.vehicle.id,
        startAt: result.period.startAt,
        endAt: result.period.endAt,
        returnBranchId: result.period.returnBranchId,
        idempotencyKey: newIdempotencyKey(),
        quote: result.quote,
      });
    },
  });

  const createMutation = useMutation({
    mutationFn: (active: BoundQuote) =>
      createReservationForCustomer(
        {
          customerUserId: active.customerId,
          vehicleId: active.quote.vehicle.id,
          startAt: active.quote.startAt,
          endAt: active.quote.endAt,
          pickupBranchId: active.quote.pickupBranchId,
          returnBranchId: active.quote.returnBranchId,
          quoteFingerprint: active.quote.fingerprint,
        },
        active.idempotencyKey,
      ),
    onSuccess: async (reservation) => {
      await invalidateRentalData(queryClient);
      await navigate(`/admin/reservations/${reservation.id}#billing`);
    },
    onError: (error: Error) => {
      if (error instanceof ApiError && error.status === 409) {
        // Availability or price changed: invalidate old quote and refresh availability.
        quoteRequestSeqRef.current += 1;
        setBoundQuote(undefined);
        quoteMutation.reset();
        setConflictNotice(
          tr(
            'Availability or price changed while confirming. The vehicle list was refreshed—select a vehicle and confirm the new quote.',
          ),
        );
        void vehiclesQuery.refetch();
      }
    },
  });

  const selectCustomer = (userId: string | undefined) => {
    invalidateSelection();
    const next = new URLSearchParams(searchParams);
    if (userId === undefined) next.delete('customerId');
    else next.set('customerId', userId);
    setSearchParams(next);
  };

  const searchVehicles = form.handleSubmit((value) => {
    invalidateSelection();
    setVehiclePage(1);
    setPeriod({
      startAt: new Date(value.startAt).toISOString(),
      endAt: new Date(value.endAt).toISOString(),
      pickupBranch: value.pickupBranch === '' ? undefined : value.pickupBranch,
      returnBranchId: value.returnBranchId === '' ? undefined : value.returnBranchId,
    });
  });

  const handleSelectVehicle = (item: VehicleListItem) => {
    if (customerId === undefined || period === undefined || isPeriodDraftDirty) return;
    quoteRequestSeqRef.current += 1;
    const requestId = quoteRequestSeqRef.current;
    setSelectedVehicle(item);
    setBoundQuote(undefined);
    setConflictNotice(null);
    createMutation.reset();
    quoteMutation.mutate({ requestId, customerId, vehicle: item, period });
  };

  const updateFilter = <K extends keyof VehicleFiltersState>(
    key: K,
    value: VehicleFiltersState[K],
  ) => {
    setVehicleFilters((current) => ({ ...current, [key]: value }));
    setVehiclePage(1);
  };

  const customer = customerQuery.data;
  const activeQuote =
    !isPeriodDraftDirty &&
    boundQuote !== undefined &&
    customerId !== undefined &&
    period !== undefined &&
    selectedVehicle !== undefined &&
    boundQuote.customerId === customerId &&
    boundQuote.vehicleId === selectedVehicle.id &&
    boundQuote.startAt === period.startAt &&
    boundQuote.endAt === period.endAt &&
    boundQuote.returnBranchId === period.returnBranchId
      ? boundQuote
      : undefined;

  const estimatedDays = period !== undefined ? estimateDays(period.startAt, period.endAt) : 1;

  const readinessPeriod =
    period !== undefined
      ? { startAt: period.startAt, endAt: period.endAt }
      : watchedPeriod.startAt &&
          watchedPeriod.endAt &&
          !Number.isNaN(Date.parse(watchedPeriod.startAt)) &&
          !Number.isNaN(Date.parse(watchedPeriod.endAt)) &&
          Date.parse(watchedPeriod.endAt) > Date.parse(watchedPeriod.startAt)
        ? {
            startAt: new Date(watchedPeriod.startAt).toISOString(),
            endAt: new Date(watchedPeriod.endAt).toISOString(),
          }
        : undefined;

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
              <SelectedCustomer
                customer={customer}
                period={readinessPeriod}
                onChange={() => selectCustomer(undefined)}
              />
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
                {tr('Pick-up branch')}
                <select {...form.register('pickupBranch')}>
                  <option value="">{tr('Any branch')}</option>
                  {(branchesQuery.data ?? []).map((branch) => (
                    <option key={branch.id} value={branch.name}>
                      {branch.name}
                    </option>
                  ))}
                </select>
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
            {isPeriodDraftDirty && (
              <wa-callout variant="warning" size="s">
                <wa-icon slot="icon" name="clock-rotate-left"></wa-icon>
                {tr(
                  'Dates or branches changed. Search available cars again to refresh availability and price.',
                )}
              </wa-callout>
            )}
            <button className="wa-brand wa-accent wa-align-self-start" type="submit">
              <wa-icon name="magnifying-glass"></wa-icon>
              <span>{tr('Find available cars')}</span>
            </button>
          </form>
        </wa-card>
      )}

      {customer !== undefined && period !== undefined && !isPeriodDraftDirty && (
        <wa-card>
          <h2 slot="header">{tr('3. Vehicle and price')}</h2>
          <div className="wa-stack wa-gap-l">
            <div className="filter-grid">
              <label>
                {tr('Make or model')}
                <input
                  maxLength={100}
                  placeholder={tr('e.g. Škoda Octavia')}
                  value={vehicleFilters.query}
                  onChange={(event) => updateFilter('query', event.target.value)}
                />
              </label>
              <label>
                {tr('Category')}
                <select
                  value={vehicleFilters.category}
                  onChange={(event) =>
                    updateFilter('category', event.target.value as VehicleCategory | '')
                  }
                >
                  <option value="">{tr('Any')}</option>
                  <option value="ECONOMY">{tr('Economy')}</option>
                  <option value="COMPACT">{tr('Compact')}</option>
                  <option value="SUV">{tr('SUV')}</option>
                  <option value="PREMIUM">{tr('Premium')}</option>
                  <option value="VAN">{tr('Van')}</option>
                </select>
              </label>
              <label>
                {tr('Transmission')}
                <select
                  value={vehicleFilters.transmission}
                  onChange={(event) =>
                    updateFilter('transmission', event.target.value as Transmission | '')
                  }
                >
                  <option value="">{tr('Any')}</option>
                  <option value="AUTOMATIC">{tr('Automatic')}</option>
                  <option value="MANUAL">{tr('Manual')}</option>
                </select>
              </label>
              <label>
                {tr('Fuel')}
                <select
                  value={vehicleFilters.fuelType}
                  onChange={(event) =>
                    updateFilter('fuelType', event.target.value as FuelType | '')
                  }
                >
                  <option value="">{tr('Any')}</option>
                  <option value="PETROL">{tr('Petrol')}</option>
                  <option value="DIESEL">{tr('Diesel')}</option>
                  <option value="HYBRID">{tr('Hybrid')}</option>
                  <option value="ELECTRIC">{tr('Electric')}</option>
                </select>
              </label>
              <label>
                {tr('Min. seats')}
                <input
                  type="number"
                  min={1}
                  max={20}
                  placeholder={tr('e.g. 5')}
                  value={vehicleFilters.seats}
                  onChange={(event) => updateFilter('seats', event.target.value)}
                />
              </label>
              <label>
                {tr('Max. daily rate')}
                <input
                  type="number"
                  min={0}
                  step="50"
                  value={vehicleFilters.maxDailyRate}
                  onChange={(event) => updateFilter('maxDailyRate', event.target.value)}
                />
              </label>
              <label>
                {tr('Max. total price')}
                <input
                  type="number"
                  min={0}
                  step="100"
                  value={vehicleFilters.maxTotalPrice}
                  onChange={(event) => updateFilter('maxTotalPrice', event.target.value)}
                />
              </label>
              <label>
                {tr('Sort by')}
                <select
                  value={vehicleFilters.sort}
                  onChange={(event) => updateFilter('sort', event.target.value as VehicleSort)}
                >
                  <option value="PRICE_ASC">{tr('Lowest price')}</option>
                  <option value="PRICE_DESC">{tr('Highest price')}</option>
                  <option value="NAME_ASC">{tr('Name A–Z')}</option>
                </select>
              </label>
            </div>

            {conflictNotice !== null && (
              <wa-callout variant="warning" role="alert">
                <wa-icon slot="icon" name="triangle-exclamation"></wa-icon>
                {conflictNotice}
              </wa-callout>
            )}

            <QueryPanel
              isPending={vehiclesQuery.isPending}
              error={vehiclesQuery.error}
              loadingLabel={tr('Loading available cars…')}
            >
              {vehiclesQuery.data?.items.length === 0 ? (
                <wa-callout variant="neutral">
                  <wa-icon slot="icon" name="car-side"></wa-icon>
                  {tr('No car is available for the selected period and filters.')}
                </wa-callout>
              ) : (
                <div className="wa-stack wa-gap-m">
                  <div className="admin-vehicle-list">
                    {vehiclesQuery.data?.items.map((item) => {
                      const isSelected = selectedVehicle?.id === item.id;
                      const estTotal = item.dailyRate * estimatedDays;
                      return (
                        <article
                          key={item.id}
                          className={`admin-vehicle-option${isSelected ? ' is-selected' : ''}`}
                        >
                          <div className="admin-vehicle-thumb">
                            <VehicleThumbnail thumbnail={item.thumbnail} />
                          </div>
                          <div className="admin-vehicle-info">
                            <div className="wa-cluster wa-gap-xs wa-align-items-center">
                              <strong>
                                {item.make} {item.model}
                              </strong>
                              <wa-tag variant="neutral" size="s" pill>
                                {tr(item.category)}
                              </wa-tag>
                            </div>
                            <p className="vehicle-specs muted">
                              <span>{tr(item.transmission)}</span>
                              <span>·</span>
                              <span>{tr(item.fuelType)}</span>
                              <span>·</span>
                              <span>
                                {item.seats} {tr('seats')}
                              </span>
                              <span>·</span>
                              <span>{item.branchName}</span>
                            </p>
                          </div>
                          <div className="admin-vehicle-price">
                            <strong>
                              {formatMoney(item.dailyRate, item.currency)} {tr('/ day')}
                            </strong>
                            <span className="muted">
                              ≈ {formatMoney(estTotal, item.currency)} ({estimatedDays}{' '}
                              {tr(estimatedDays === 1 ? 'day' : 'days')})
                            </span>
                            <button
                              type="button"
                              className={
                                isSelected
                                  ? 'wa-brand wa-accent wa-size-s'
                                  : 'wa-neutral wa-outlined wa-size-s'
                              }
                              aria-pressed={isSelected}
                              onClick={() => handleSelectVehicle(item)}
                            >
                              <wa-icon name={isSelected ? 'circle-check' : 'car-side'}></wa-icon>
                              <span>{tr(isSelected ? 'Selected' : 'Select car')}</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {vehiclesQuery.data !== undefined && (
                    <Pagination
                      page={vehiclesQuery.data.page}
                      limit={vehiclesQuery.data.limit}
                      total={vehiclesQuery.data.total}
                      hasMore={vehiclesQuery.data.hasMore}
                      onPageChange={setVehiclePage}
                    />
                  )}
                </div>
              )}
            </QueryPanel>

            {quoteMutation.isPending && <p className="muted">{tr('Checking price…')}</p>}
            {quoteMutation.isError && <ErrorPanel error={quoteMutation.error} />}
          </div>
        </wa-card>
      )}

      {customer !== undefined && activeQuote !== undefined && (
        <wa-card>
          <h2 slot="header">{tr('4. Confirm')}</h2>
          <div className="wa-stack wa-gap-m">
            <dl className="spec-grid">
              <div>
                <dt className="muted">{tr('Customer')}</dt>
                <dd>
                  {customer.fullName}
                  <span className="cell-sub">{customer.email}</span>
                </dd>
              </div>
              <div>
                <dt className="muted">{tr('Vehicle')}</dt>
                <dd>
                  {activeQuote.quote.vehicle.make} {activeQuote.quote.vehicle.model}
                </dd>
              </div>
              <div>
                <dt className="muted">{tr('Rental period')}</dt>
                <dd>
                  <Interval
                    from={formatDateTime(activeQuote.quote.startAt)}
                    to={formatDateTime(activeQuote.quote.endAt)}
                  />{' '}
                  · {activeQuote.quote.rentalDays}{' '}
                  {tr(activeQuote.quote.rentalDays === 1 ? 'day' : 'days')}
                </dd>
              </div>
              <div>
                <dt className="muted">{tr('Branches')}</dt>
                <dd>
                  <Interval
                    from={activeQuote.quote.pickupBranchName}
                    to={activeQuote.quote.returnBranchName}
                  />
                </dd>
              </div>
              <div>
                <dt className="muted">{tr('Total')}</dt>
                <dd className="price-large">
                  {formatMoney(activeQuote.quote.totalPrice, activeQuote.quote.currency)}
                </dd>
              </div>
            </dl>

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
              onClick={() => createMutation.mutate(activeQuote)}
            >
              <wa-icon name="circle-check"></wa-icon>
              <span>
                {createMutation.isPending
                  ? tr('Creating reservation…')
                  : `${tr('Create reservation for')} ${formatMoney(activeQuote.quote.totalPrice, activeQuote.quote.currency)}`}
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
  readonly period?: { readonly startAt: string; readonly endAt: string };
  readonly onChange: () => void;
}

function SelectedCustomer({ customer, period, onChange }: SelectedCustomerProps) {
  const tr = useT();
  const [isEditingProfile, setIsEditingProfile] = useState(false);

  const intervalReadinessQuery = useQuery({
    queryKey: [
      queryKeys.customerProfile,
      customer.userId,
      'readiness',
      period?.startAt,
      period?.endAt,
    ],
    queryFn: () => getCustomerDriverReadiness(customer.userId, period!),
    enabled: period !== undefined,
  });

  const readiness = intervalReadinessQuery.data ?? customer.readiness;
  const failedCount = readiness.checks.filter((item) => item.result !== 'OK').length;

  return (
    <div className="wa-stack wa-gap-m">
      <div className="wa-split wa-align-items-start wa-gap-m">
        <div className="customer-identity">
          <div className="wa-cluster wa-gap-xs wa-align-items-center">
            <strong>{customer.fullName}</strong>
            <wa-tag variant={customer.role === 'ADMIN' ? 'brand' : 'neutral'} size="s" pill>
              {tr(customer.role)}
            </wa-tag>
            <wa-tag
              variant={customer.accountStatus === 'ENABLED' ? 'neutral' : 'brand'}
              size="s"
              pill
            >
              {tr(customer.accountStatus === 'ENABLED' ? 'Online account' : 'Offline customer')}
            </wa-tag>
          </div>
          <span className="customer-identity-meta">{customer.email}</span>
          {customer.phone !== null && (
            <span className="customer-identity-meta">{customer.phone}</span>
          )}
        </div>
        <div className="wa-cluster wa-gap-s">
          <Link
            className="wa-button wa-neutral wa-outlined wa-size-s"
            to={`/admin/customers/${customer.userId}`}
          >
            {tr('Customer detail')}
          </Link>
          <button className="wa-neutral wa-outlined wa-size-s" type="button" onClick={onChange}>
            {tr('Change customer')}
          </button>
        </div>
      </div>

      {intervalReadinessQuery.isError ? (
        <wa-callout variant="warning" size="s">
          <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
          {tr('Could not check driver profile for the chosen period.')}
        </wa-callout>
      ) : readiness.isReady ? (
        <wa-callout variant="success" size="s">
          <wa-icon slot="icon" name="circle-check"></wa-icon>
          {tr('Driver profile is complete for the selected period.')}
        </wa-callout>
      ) : (
        <div className="wa-stack wa-gap-s">
          <wa-callout variant="warning" size="s">
            <wa-icon slot="icon" name="id-card"></wa-icon>
            <div className="wa-split wa-align-items-center wa-gap-m">
              <span>
                {tr('Driver profile is incomplete')} ({failedCount} / {readiness.checks.length}).{' '}
                {tr(
                  'The booking can be made now, but the car can only be handed over once all driver details are complete.',
                )}
              </span>
              <button
                type="button"
                className="wa-neutral wa-outlined wa-size-s"
                onClick={() => setIsEditingProfile((open) => !open)}
              >
                <wa-icon name={isEditingProfile ? 'xmark' : 'pen'}></wa-icon>
                <span>{tr(isEditingProfile ? 'Close editor' : 'Complete details')}</span>
              </button>
            </div>
          </wa-callout>

          {!isEditingProfile && (
            <details className="readiness-details">
              <summary>{tr('Show driver readiness details')}</summary>
              <div className="readiness-details-body">
                <DriverReadinessList checks={readiness.checks} />
              </div>
            </details>
          )}
        </div>
      )}

      {isEditingProfile && (
        <div className="inline-panel">
          <AdminCustomerProfileForm
            userId={customer.userId}
            profile={customer.profile}
            onSaved={() => setIsEditingProfile(false)}
            onCancel={() => setIsEditingProfile(false)}
          />
        </div>
      )}
    </div>
  );
}
