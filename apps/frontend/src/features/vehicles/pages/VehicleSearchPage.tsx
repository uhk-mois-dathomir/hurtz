import { estimateRentalDays } from '../schemas/rental-estimate';
import { queryKeys } from '../../../shared/api/query-keys';
import { Pagination } from '../../../shared/components/Pagination';
import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { LoadingPanel } from '../../../shared/components/QueryPanel';
import { VehicleThumbnail } from '../components/VehicleThumbnail';
import { formatMoney } from '../../../shared/utils/money';
import { getBranchDetails, searchAvailableVehicles } from '../api/vehicles.api';
import { VEHICLE_SORTS, type VehicleSort } from '../schemas/vehicle-sort';
import {
  clearedSearchFor,
  readSearch,
  readSearchPage,
  searchParamsFor,
  searchSchema,
  toFilters,
  type SearchForm,
} from '../schemas/search-state';
import { PageHeader } from '../../../shared/components/PageHeader';

const RESULTS_PER_PAGE = 12;

const SORT_LABELS: Readonly<Record<VehicleSort, string>> = {
  PRICE_ASC: 'Price: lowest first',
  PRICE_DESC: 'Price: highest first',
  NAME_ASC: 'Make and model A–Z',
};
const sortSchema = z.enum(VEHICLE_SORTS);

export function VehicleSearchPage() {
  const [params] = useSearchParams();
  return <VehicleSearchContent key={params.toString()} params={params} />;
}

function VehicleSearchContent({ params }: { readonly params: URLSearchParams }) {
  const tr = useT();
  const [, setParams] = useSearchParams();
  const [defaultValues] = useState(() => readSearch(params));
  const filters = { ...toFilters(defaultValues), page: readSearchPage(params) };
  const setFilters = (value: typeof filters | ReturnType<typeof toFilters>) =>
    setParams(searchParamsFor(value));
  const form = useForm<SearchForm>({
    resolver: zodResolver(searchSchema),
    defaultValues,
  });

  const branchesQuery = useQuery({
    queryKey: [queryKeys.branches],
    queryFn: getBranchDetails,
    staleTime: 5 * 60_000,
  });

  const vehiclesQuery = useQuery({
    queryKey: [queryKeys.vehicleAvailability, filters],
    queryFn: () => searchAvailableVehicles({ ...filters, limit: RESULTS_PER_PAGE }),
  });
  const vehicles = vehiclesQuery.data?.items;
  const estimatedDays = new Map(
    branchesQuery.data?.map((branch) => [
      branch.name,
      estimateRentalDays(filters.startAt, filters.endAt, branch.timeZone),
    ]),
  );

  const reserveSearch = new URLSearchParams({
    startAt: filters.startAt,
    endAt: filters.endAt,
  }).toString();

  return (
    <div className="wa-stack wa-gap-xl">
      <PageHeader
        title={tr('Available cars')}
        description={tr('Search by dates, vehicle, category, fuel, transmission, seats and price.')}
      />

      <wa-card className="search-card">
        <form
          noValidate
          className="filter-form"
          onSubmit={(event) => {
            void form.handleSubmit((value) => setFilters(toFilters(value)))(event);
          }}
        >
          <div className="search-primary">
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
              <span className="field-error">{tr(form.formState.errors.endAt?.message ?? '')}</span>
            </label>
            <label>
              {tr('Branch')}
              <select {...form.register('branch')}>
                <option value="">{tr('Any branch')}</option>
                {branchesQuery.data?.map((branch) => (
                  <option key={branch.id} value={branch.name}>
                    {branch.name}
                  </option>
                ))}
              </select>
              <span className="field-error" />
            </label>
            <button className="wa-brand wa-accent" type="submit">
              <wa-icon name="magnifying-glass"></wa-icon>
              <span>{tr('Search cars')}</span>
            </button>
          </div>

          <wa-details summary={tr('More filters')}>
            <div className="filter-grid">
              <label>
                {tr('Vehicle')}
                <input placeholder="Skoda Octavia" {...form.register('query')} />
              </label>
              <label>
                {tr('Category')}
                <select {...form.register('category')}>
                  <option value="">{tr('Any')}</option>
                  <option value="ECONOMY">{tr('Economy')}</option>
                  <option value="COMPACT">{tr('Compact')}</option>
                  <option value="SUV">SUV</option>
                  <option value="VAN">{tr('Van')}</option>
                  <option value="PREMIUM">Premium</option>
                </select>
              </label>
              <label>
                {tr('Transmission')}
                <select {...form.register('transmission')}>
                  <option value="">{tr('Any')}</option>
                  <option value="AUTOMATIC">{tr('Automatic')}</option>
                  <option value="MANUAL">{tr('Manual')}</option>
                </select>
              </label>
              <label>
                {tr('Fuel')}
                <select {...form.register('fuelType')}>
                  <option value="">{tr('Any')}</option>
                  <option value="PETROL">{tr('Petrol')}</option>
                  <option value="DIESEL">Diesel</option>
                  <option value="HYBRID">{tr('Hybrid')}</option>
                  <option value="ELECTRIC">{tr('Electric')}</option>
                </select>
              </label>
              <label>
                {tr('Minimum seats')}
                <input inputMode="numeric" placeholder={tr('e.g. 5')} {...form.register('seats')} />
                <span className="field-error">
                  {tr(form.formState.errors.seats?.message ?? '')}
                </span>
              </label>
              <label>
                {tr('Max daily price')}
                <input inputMode="decimal" placeholder="CZK" {...form.register('maxDailyRate')} />
                <span className="field-error">
                  {tr(form.formState.errors.maxDailyRate?.message ?? '')}
                </span>
              </label>
              <label>
                {tr('Max total rental price')}
                <input
                  inputMode="decimal"
                  placeholder={tr('e.g. 8000')}
                  {...form.register('maxTotalPrice')}
                />
                <span className="field-error">
                  {tr(form.formState.errors.maxTotalPrice?.message ?? '')}
                </span>
              </label>
            </div>
          </wa-details>
        </form>
      </wa-card>

      {vehiclesQuery.isLoading && <LoadingPanel label={tr('Loading available cars…')} />}
      {vehiclesQuery.isError && (
        <ErrorPanel
          error={vehiclesQuery.error}
          onRetry={() => void vehiclesQuery.refetch()}
          isRetrying={vehiclesQuery.isFetching}
        />
      )}
      {vehicles?.length === 0 && (
        <wa-callout variant="neutral">
          <wa-icon slot="icon" name="car-burst"></wa-icon>
          {tr('No car matches these filters and dates. Try widening the search.')}
        </wa-callout>
      )}

      <div className="wa-split wa-align-items-end">
        <p className="muted" role="status">
          {vehicles !== undefined &&
            vehicles.length > 0 &&
            `${vehiclesQuery.data?.total ?? vehicles.length} ${tr('available cars')}`}
        </p>
        <div className="wa-cluster wa-gap-s wa-align-items-end">
          <label>
            {tr('Sort by')}
            <select
              className="wa-size-s"
              value={filters.sort ?? 'PRICE_ASC'}
              onChange={(event) =>
                setFilters({ ...filters, sort: sortSchema.parse(event.target.value), page: 1 })
              }
            >
              {VEHICLE_SORTS.map((sort) => (
                <option key={sort} value={sort}>
                  {tr(SORT_LABELS[sort])}
                </option>
              ))}
            </select>
          </label>
          <button
            className="wa-neutral wa-outlined wa-size-s"
            type="button"
            onClick={() => setParams(clearedSearchFor(filters))}
          >
            <wa-icon name="filter-circle-xmark"></wa-icon>
            <span>{tr('Clear all filters')}</span>
          </button>
        </div>
      </div>

      <section className="vehicle-grid" aria-label={tr('Available vehicles')}>
        {vehicles?.map((vehicle) => (
          <wa-card key={vehicle.id} className="vehicle-card">
            <Link
              slot="media"
              to={`/vehicles/${vehicle.id}?${searchParamsFor(filters)}`}
              className="vehicle-photo-link"
              aria-label={`${vehicle.make} ${vehicle.model}`}
            >
              <VehicleThumbnail thumbnail={vehicle.thumbnail} />
              <wa-tag variant="brand" appearance="filled" size="s" pill>
                {tr(vehicle.category)}
              </wa-tag>
            </Link>

            <h3 className="vehicle-title">
              {vehicle.make} {vehicle.model}
            </h3>
            <p className="vehicle-meta muted">
              <wa-icon name="location-dot"></wa-icon>
              {vehicle.branchName}
            </p>
            <p className="vehicle-specs muted">
              <span>
                <wa-icon name="gear"></wa-icon>
                {tr(vehicle.transmission).toLowerCase()}
              </span>
              <span>
                <wa-icon name="gas-pump"></wa-icon>
                {tr(vehicle.fuelType).toLowerCase()}
              </span>
              <span>
                <wa-icon name="user-group"></wa-icon>
                {vehicle.seats}
              </span>
            </p>
            <p className="price">
              <strong>{formatMoney(vehicle.dailyRate, vehicle.currency)}</strong>
              <span className="muted">{tr('/ day')}</span>
            </p>

            {estimatedDays.get(vehicle.branchName) !== undefined && (
              <p className="muted estimate">
                {tr('Estimated rental total')}:{' '}
                {formatMoney(
                  vehicle.dailyRate * (estimatedDays.get(vehicle.branchName) ?? 1),
                  vehicle.currency,
                )}
              </p>
            )}
            <div slot="footer" className="vehicle-actions">
              <Link
                className="wa-button wa-neutral wa-outlined wa-size-s"
                to={`/vehicles/${vehicle.id}?${searchParamsFor(filters)}`}
              >
                {tr('Details')}
              </Link>
              <Link
                className="wa-button wa-brand wa-accent wa-size-s"
                to={`/reserve/${vehicle.id}?${reserveSearch}`}
              >
                {tr('Reserve')}
              </Link>
            </div>
          </wa-card>
        ))}
      </section>
      {vehiclesQuery.data !== undefined && (
        <Pagination
          {...vehiclesQuery.data}
          onPageChange={(page) => setFilters({ ...filters, page })}
        />
      )}
    </div>
  );
}
