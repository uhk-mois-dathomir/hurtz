import { z } from 'zod';
import { moneyInput } from '../../../shared/schemas/money-input';
import { defaultRentalInterval, toDateTimeLocal } from '../../../shared/utils/date';
import type { AvailabilityFilters } from '../api/vehicles.api';
import { VEHICLE_SORTS } from './vehicle-sort';

export const searchSchema = z
  .object({
    startAt: z.string().min(1, 'Start date is required'),
    endAt: z.string().min(1, 'End date is required'),
    query: z.string().max(100),
    category: z.enum(['', 'ECONOMY', 'COMPACT', 'SUV', 'VAN', 'PREMIUM']),
    transmission: z.enum(['', 'MANUAL', 'AUTOMATIC']),
    fuelType: z.enum(['', 'PETROL', 'DIESEL', 'HYBRID', 'ELECTRIC']),
    seats: z.string(),
    maxDailyRate: z.union([z.literal(''), moneyInput(0, 'Enter a valid daily rate')]),
    maxTotalPrice: z.union([z.literal(''), moneyInput(0, 'Enter a valid total price')]),
    branch: z.string().max(120),
    sort: z.enum(['', ...VEHICLE_SORTS]),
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

export type SearchForm = z.infer<typeof searchSchema>;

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
    maxTotalPrice: '',
    branch: '',
    sort: '',
  };
}

/** Keeps the chosen dates but drops every other filter and the sort order. */
export function clearedSearchFor(filters: Pick<AvailabilityFilters, 'startAt' | 'endAt'>) {
  return new URLSearchParams({ startAt: filters.startAt, endAt: filters.endAt });
}

export function toFilters(form: SearchForm): AvailabilityFilters {
  return {
    startAt: new Date(form.startAt).toISOString(),
    endAt: new Date(form.endAt).toISOString(),
    query: form.query.trim() === '' ? undefined : form.query.trim(),
    category: form.category === '' ? undefined : form.category,
    transmission: form.transmission === '' ? undefined : form.transmission,
    fuelType: form.fuelType === '' ? undefined : form.fuelType,
    seats: form.seats === '' ? undefined : Number(form.seats),
    maxDailyRate: form.maxDailyRate === '' ? undefined : Number(form.maxDailyRate),
    maxTotalPrice: form.maxTotalPrice === '' ? undefined : Number(form.maxTotalPrice),
    branch: form.branch.trim() === '' ? undefined : form.branch.trim(),
    sort: form.sort === '' ? undefined : form.sort,
  };
}

export function readSearch(params: URLSearchParams): SearchForm {
  const defaults = createDefaultValues();
  const fields = Object.fromEntries(params);
  for (const name of ['startAt', 'endAt']) {
    const value = params.get(name);
    if (value !== null && Number.isFinite(Date.parse(value)))
      fields[name] = toDateTimeLocal(new Date(value));
    else delete fields[name];
  }
  const parsed = searchSchema.safeParse({ ...defaults, ...fields });
  return parsed.success ? parsed.data : defaults;
}

export function searchParamsFor(filters: AvailabilityFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return params;
}

export function readSearchPage(params: URLSearchParams): number {
  const page = Number(params.get('page') ?? 1);
  return Number.isSafeInteger(page) && page > 0 && page <= 10000 ? page : 1;
}
