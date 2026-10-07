import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';

import { defaultRentalInterval } from '../../../shared/utils/date';
import {
  getBranches,
  searchAvailableVehicles,
  type AvailabilityFilters,
} from '../api/vehicles.api';

const searchSchema = z
  .object({
    startAt: z.string().min(1, 'Start date is required'),
    endAt: z.string().min(1, 'End date is required'),
    query: z.string().max(100),
    category: z.enum(['', 'ECONOMY', 'COMPACT', 'SUV', 'VAN', 'PREMIUM']),
    transmission: z.enum(['', 'MANUAL', 'AUTOMATIC']),
    fuelType: z.enum(['', 'PETROL', 'DIESEL', 'HYBRID', 'ELECTRIC']),
    seats: z.string(),
    maxDailyRate: z.string(),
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
    if (
      value.seats !== '' &&
      (!Number.isInteger(Number(value.seats)) || Number(value.seats) < 1)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['seats'],
        message: 'Seats must be a positive integer',
      });
    }
    if (value.maxDailyRate !== '' && Number(value.maxDailyRate) < 0) {
      context.addIssue({
        code: 'custom',
        path: ['maxDailyRate'],
        message: 'Price cannot be negative',
      });
    }
  });

type SearchForm = z.infer<typeof searchSchema>;

const defaultInterval = defaultRentalInterval();
const defaultValues: SearchForm = {
  ...defaultInterval,
  query: '',
  category: '',
  transmission: '',
  fuelType: '',
  seats: '',
  maxDailyRate: '',
  branch: '',
};

function toFilters(form: SearchForm): AvailabilityFilters {
  return {
    startAt: new Date(form.startAt).toISOString(),
    endAt: new Date(form.endAt).toISOString(),
    query: form.query.trim() === '' ? undefined : form.query.trim(),
    category: form.category === '' ? undefined : form.category,
    transmission: form.transmission === '' ? undefined : form.transmission,
    fuelType: form.fuelType === '' ? undefined : form.fuelType,
    seats: form.seats === '' ? undefined : Number(form.seats),
    maxDailyRate:
      form.maxDailyRate === '' ? undefined : Number(form.maxDailyRate),
    branch: form.branch.trim() === '' ? undefined : form.branch.trim(),
  };
}

export function VehicleSearchPage() {
  const [filters, setFilters] = useState<AvailabilityFilters>(() =>
    toFilters(defaultValues),
  );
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
    queryFn: () => searchAvailableVehicles(filters),
  });

  const reserveSearch = new URLSearchParams({
    startAt: filters.startAt,
    endAt: filters.endAt,
  }).toString();

  return (
    <div className="stack-lg">
      <section className="hero">
        <div>
          <p className="eyebrow">Car rental, without the friction</p>
          <h1>Find the right car for the trip.</h1>
          <p className="hero-copy">
            Search by dates, vehicle, category, fuel, transmission, seats and
            price. The same availability logic is exposed to the AI through
            MCP.
          </p>
        </div>
        <div className="hero-stat">
          <strong>{vehiclesQuery.data?.length ?? '—'}</strong>
          <span>available cars</span>
        </div>
      </section>

      <form
        className="filter-card"
        onSubmit={form.handleSubmit((value) => setFilters(toFilters(value)))}
      >
        <label>
          Pick-up
          <input type="datetime-local" {...form.register('startAt')} />
          <span className="field-error">
            {form.formState.errors.startAt?.message}
          </span>
        </label>
        <label>
          Return
          <input type="datetime-local" {...form.register('endAt')} />
          <span className="field-error">
            {form.formState.errors.endAt?.message}
          </span>
        </label>
        <label>
          Vehicle
          <input
            placeholder="Skoda Octavia"
            {...form.register('query')}
          />
        </label>
        <label>
          Category
          <select {...form.register('category')}>
            <option value="">Any</option>
            <option value="ECONOMY">Economy</option>
            <option value="COMPACT">Compact</option>
            <option value="SUV">SUV</option>
            <option value="VAN">Van</option>
            <option value="PREMIUM">Premium</option>
          </select>
        </label>
        <label>
          Transmission
          <select {...form.register('transmission')}>
            <option value="">Any</option>
            <option value="AUTOMATIC">Automatic</option>
            <option value="MANUAL">Manual</option>
          </select>
        </label>
        <label>
          Fuel
          <select {...form.register('fuelType')}>
            <option value="">Any</option>
            <option value="PETROL">Petrol</option>
            <option value="DIESEL">Diesel</option>
            <option value="HYBRID">Hybrid</option>
            <option value="ELECTRIC">Electric</option>
          </select>
        </label>
        <label>
          Minimum seats
          <input
            inputMode="numeric"
            placeholder="e.g. 5"
            {...form.register('seats')}
          />
          <span className="field-error">
            {form.formState.errors.seats?.message}
          </span>
        </label>
        <label>
          Max daily price
          <input
            inputMode="decimal"
            placeholder="CZK"
            {...form.register('maxDailyRate')}
          />
          <span className="field-error">
            {form.formState.errors.maxDailyRate?.message}
          </span>
        </label>
        <label className="filter-branch">
          Branch
          <input
            list="vehicle-branches"
            placeholder="Any branch"
            {...form.register('branch')}
          />
          <datalist id="vehicle-branches">
            {branchesQuery.data?.map((branch) => (
              <option key={branch} value={branch} />
            ))}
          </datalist>
        </label>
        <button className="button button-primary" type="submit">
          Search cars
        </button>
      </form>

      {vehiclesQuery.isLoading && (
        <div className="panel">Loading available cars…</div>
      )}
      {vehiclesQuery.isError && (
        <div className="error-panel">{vehiclesQuery.error.message}</div>
      )}
      {vehiclesQuery.data?.length === 0 && (
        <div className="panel">
          No car matches these filters and dates. Try widening the search.
        </div>
      )}

      <section className="vehicle-grid" aria-label="Available vehicles">
        {vehiclesQuery.data?.map((vehicle) => (
          <article className="vehicle-card" key={vehicle.id}>
            <div className="vehicle-card-topline">
              <span className="pill">{vehicle.category}</span>
              <span>{vehicle.branchName}</span>
            </div>
            <div>
              <h2>
                {vehicle.make} {vehicle.model}
              </h2>
              <p className="muted">
                {vehicle.transmission.toLowerCase()} ·{' '}
                {vehicle.fuelType.toLowerCase()} · {vehicle.seats} seats
              </p>
            </div>
            <div className="vehicle-price">
              <strong>
                {vehicle.dailyRate.toLocaleString('cs-CZ')} Kč
              </strong>
              <span>/ day</span>
            </div>
            <div className="card-actions">
              <Link
                className="button button-secondary"
                to={`/vehicles/${vehicle.id}`}
              >
                Details
              </Link>
              <Link
                className="button button-primary"
                to={`/reserve/${vehicle.id}?${reserveSearch}`}
              >
                Reserve
              </Link>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
