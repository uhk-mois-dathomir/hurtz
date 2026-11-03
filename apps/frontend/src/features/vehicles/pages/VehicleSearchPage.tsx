import { moneyInput } from '../../../shared/schemas/money-input';
import { Pagination } from '../../../shared/components/Pagination';
import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';

import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { LoadingPanel } from '../../../shared/components/QueryPanel';
import { VehicleThumbnail } from '../components/VehicleThumbnail';
import { defaultRentalInterval } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import {
  getBranches,
  searchAvailableVehicles,
  type AvailabilityFilters,
} from '../api/vehicles.api';
import { PageHeader } from '../../../shared/components/PageHeader';

const RESULTS_PER_PAGE = 12;

const searchSchema = z
  .object({
    startAt: z.string().min(1, 'Start date is required'),
    endAt: z.string().min(1, 'End date is required'),
    query: z.string().max(100),
    category: z.enum(['', 'ECONOMY', 'COMPACT', 'SUV', 'VAN', 'PREMIUM']),
    transmission: z.enum(['', 'MANUAL', 'AUTOMATIC']),
    fuelType: z.enum(['', 'PETROL', 'DIESEL', 'HYBRID', 'ELECTRIC']),
    seats: z.string(),
    maxDailyRate: z.union([z.literal(''), moneyInput(0, 'Enter a valid daily rate')]),
    branch: z.string().max(120),
  })
  .superRefine((value, context) => {
    if (new Date(value.endAt).getTime() <= new Date(value.startAt).getTime()) {
      context.addIssue({
        code: 'custom',
        path: ['endAt'],
        message: 'End must be after start',
      });
    }
    if (value.seats !== '' && (!Number.isInteger(Number(value.seats)) || Number(value.seats) < 1)) {
      context.addIssue({
        code: 'custom',
        path: ['seats'],
        message: 'Seats must be a positive integer',
      });
    }
  });

type SearchForm = z.infer<typeof searchSchema>;

/**
 * Computed per mount, never at module load: a tab left open overnight must not
 * pre-fill yesterday's pick-up date.
 */
function createDefaultValues(): SearchForm {
  return {
    ...defaultRentalInterval(),
    query: '',
    category: '',
    transmission: '',
    fuelType: '',
    seats: '',
    maxDailyRate: '',
    branch: '',
  };
}

function toFilters(form: SearchForm): AvailabilityFilters {
  return {
    startAt: new Date(form.startAt).toISOString(),
    endAt: new Date(form.endAt).toISOString(),
    query: form.query.trim() === '' ? undefined : form.query.trim(),
    category: form.category === '' ? undefined : form.category,
    transmission: form.transmission === '' ? undefined : form.transmission,
    fuelType: form.fuelType === '' ? undefined : form.fuelType,
    seats: form.seats === '' ? undefined : Number(form.seats),
    maxDailyRate: form.maxDailyRate === '' ? undefined : Number(form.maxDailyRate),
    branch: form.branch.trim() === '' ? undefined : form.branch.trim(),
  };
}

export function VehicleSearchPage() {
  const tr = useT();
  const [defaultValues] = useState(createDefaultValues);
  const [filters, setFilters] = useState<AvailabilityFilters>(() => toFilters(defaultValues));
  const form = useForm<SearchForm>({
    resolver: zodResolver(searchSchema),
    defaultValues,
  });

  const branchesQuery = useQuery({
    queryKey: ['vehicle-branches'],
    queryFn: getBranches,
    staleTime: 5 * 60_000,
  });

  const vehiclesQuery = useQuery({
    queryKey: ['vehicle-availability', filters],
    queryFn: () => searchAvailableVehicles({ ...filters, limit: RESULTS_PER_PAGE }),
  });
  const vehicles = vehiclesQuery.data?.items;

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

      <wa-card>
        <form
          className="filter-form"
          onSubmit={(event) => {
            void form.handleSubmit((value) => setFilters(toFilters(value)))(event);
          }}
        >
          <div className="filter-grid">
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
              <span className="field-error">{tr(form.formState.errors.seats?.message ?? '')}</span>
            </label>
            <label>
              {tr('Max daily price')}
              <input inputMode="decimal" placeholder="CZK" {...form.register('maxDailyRate')} />
              <span className="field-error">
                {tr(form.formState.errors.maxDailyRate?.message ?? '')}
              </span>
            </label>
            <label>
              {tr('Branch')}
              <input
                list="vehicle-branches"
                placeholder={tr('Any branch')}
                {...form.register('branch')}
              />
              <datalist id="vehicle-branches">
                {branchesQuery.data?.map((branch) => (
                  <option key={branch} value={branch} />
                ))}
              </datalist>
            </label>
          </div>
          <button className="wa-brand wa-filled" type="submit">
            <wa-icon name="magnifying-glass"></wa-icon>
            <span>{tr('Search cars')}</span>
          </button>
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

      {vehicles !== undefined && vehicles.length > 0 && (
        <p className="muted" role="status">
          {vehiclesQuery.data?.total ?? vehicles.length} {tr('available cars')}
        </p>
      )}

      <section className="vehicle-grid" aria-label={tr('Available vehicles')}>
        {vehicles?.map((vehicle) => (
          <wa-card key={vehicle.id}>
            <Link
              slot="media"
              to={`/vehicles/${vehicle.id}`}
              className="vehicle-photo-link"
              aria-label={`${vehicle.make} ${vehicle.model}`}
            >
              <VehicleThumbnail thumbnail={vehicle.thumbnail} />
            </Link>
            <div className="wa-stack wa-gap-s">
              <div className="wa-split">
                <wa-tag variant="brand" appearance="filled" size="s" pill>
                  {tr(vehicle.category)}
                </wa-tag>
                <span className="muted wa-cluster wa-gap-2xs">
                  <wa-icon name="location-dot"></wa-icon>
                  {vehicle.branchName}
                </span>
              </div>
              <div>
                <h2>
                  {vehicle.make} {vehicle.model}
                </h2>
                <p className="muted wa-cluster wa-gap-s">
                  <span className="wa-cluster wa-gap-3xs">
                    <wa-icon name="gear"></wa-icon>
                    {tr(vehicle.transmission).toLowerCase()}
                  </span>
                  <span className="wa-cluster wa-gap-3xs">
                    <wa-icon name="gas-pump"></wa-icon>
                    {tr(vehicle.fuelType).toLowerCase()}
                  </span>
                  <span className="wa-cluster wa-gap-3xs">
                    <wa-icon name="user-group"></wa-icon>
                    {vehicle.seats}
                  </span>
                </p>
              </div>
              <p className="wa-cluster wa-gap-3xs">
                <strong className="price-large">
                  {formatMoney(vehicle.dailyRate, vehicle.currency)}
                </strong>
                <span className="muted">{tr('/ day')}</span>
              </p>
            </div>
            <div slot="footer" className="wa-cluster wa-gap-s">
              <Link className="wa-button wa-neutral wa-outlined" to={`/vehicles/${vehicle.id}`}>
                {tr('Details')}
              </Link>
              <Link
                className="wa-button wa-brand wa-filled"
                to={`/reserve/${vehicle.id}?${reserveSearch}`}
              >
                <wa-icon name="calendar-check"></wa-icon>
                <span>{tr('Reserve')}</span>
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
