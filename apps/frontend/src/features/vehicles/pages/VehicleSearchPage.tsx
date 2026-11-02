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
import { VehicleThumbnail } from '../components/VehicleThumbnail';
import { defaultRentalInterval } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import {
  getBranches,
  searchAvailableVehicles,
  type AvailabilityFilters,
} from '../api/vehicles.api';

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
    <div className="stack-lg">
      <section className="hero">
        <div>
          <p className="eyebrow">{tr('Car rental, without the friction')}</p>
          <h1>{tr('Find the right car for the trip.')}</h1>
          <p className="hero-copy">
            {tr('Search by dates, vehicle, category, fuel, transmission, seats and price.')}
          </p>
        </div>
        <div className="hero-stat">
          <strong>{vehiclesQuery.data?.total ?? '—'}</strong>
          <span>{tr('available cars')}</span>
        </div>
      </section>

      <form
        className="filter-card"
        onSubmit={(event) => {
          void form.handleSubmit((value) => setFilters(toFilters(value)))(event);
        }}
      >
        <label>
          {tr('Pick-up')}
          <input type="datetime-local" {...form.register('startAt')} />
          <span className="field-error">{tr(form.formState.errors.startAt?.message ?? '')}</span>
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
        <label className="filter-branch">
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
        <button className="button button-primary" type="submit">
          {tr('Search cars')}
        </button>
      </form>

      {vehiclesQuery.isLoading && <div className="panel">{tr('Loading available cars…')}</div>}
      {vehiclesQuery.isError && (
        <ErrorPanel
          error={vehiclesQuery.error}
          onRetry={() => void vehiclesQuery.refetch()}
          isRetrying={vehiclesQuery.isFetching}
        />
      )}
      {vehicles?.length === 0 && (
        <div className="panel">
          {tr('No car matches these filters and dates. Try widening the search.')}
        </div>
      )}

      <section className="vehicle-grid" aria-label={tr('Available vehicles')}>
        {vehicles?.map((vehicle) => (
          <article className="vehicle-card" key={vehicle.id}>
            <Link to={`/vehicles/${vehicle.id}`} className="vehicle-card-photo-link">
              <VehicleThumbnail thumbnail={vehicle.thumbnail} />
            </Link>
            <div className="vehicle-card-topline">
              <span className="pill">{tr(vehicle.category)}</span>
              <span>{vehicle.branchName}</span>
            </div>
            <div>
              <h2>
                {vehicle.make} {vehicle.model}
              </h2>
              <p className="muted">
                {tr(vehicle.transmission).toLowerCase()} · {tr(vehicle.fuelType).toLowerCase()} ·{' '}
                {vehicle.seats}
                {tr('seats')}{' '}
              </p>
            </div>
            <div className="vehicle-price">
              <strong>{formatMoney(vehicle.dailyRate, vehicle.currency)}</strong>
              <span>{tr('/ day')}</span>
            </div>
            <div className="card-actions">
              <Link className="button button-secondary" to={`/vehicles/${vehicle.id}`}>
                {tr('Details')}
              </Link>
              <Link
                className="button button-primary"
                to={`/reserve/${vehicle.id}?${reserveSearch}`}
              >
                {tr('Reserve')}
              </Link>
            </div>
          </article>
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
