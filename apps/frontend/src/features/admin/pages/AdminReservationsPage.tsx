import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import type { ReservationStatus } from '../../../shared/api/types';
import { formatDateTime } from '../../../shared/utils/date';
import {
  pickupAdminReservation,
  returnAdminReservation,
  markNoShowAdminReservation,
  getAdminReservations,
  type AdminReservationFilters,
} from '../api/admin.api';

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
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<AdminReservationFilters>({});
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
    queryFn: () => getAdminReservations(filters),
  });

  const completeMutation = useMutation({
    mutationFn: async (action: {
      id: string;
      type: 'pickup' | 'return' | 'no-show';
      odometerKm?: number;
    }) => {
      if (action.type === 'no-show') return markNoShowAdminReservation(action.id);
      if (action.odometerKm === undefined) throw new Error('Odometer is required');
      return action.type === 'pickup'
        ? pickupAdminReservation(action.id, action.odometerKm)
        : returnAdminReservation(action.id, action.odometerKm);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-reservations'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
      ]);
    },
  });

  return (
    <div className="stack-lg">
      <section>
        <p className="eyebrow">Admin · Reservations</p>
        <h1>Reservation management</h1>
        <p className="muted">
          Search bookings, narrow the operational queue and close finished rentals.
        </p>
      </section>

      <form
        className="admin-filter-card"
        onSubmit={(event) => {
          void form.handleSubmit((value) => setFilters(toFilters(value)))(event);
        }}
      >
        <label>
          Search
          <input placeholder="Customer, e-mail or vehicle" {...form.register('query')} />
        </label>
        <label>
          Status
          <select {...form.register('status')}>
            <option value="">All</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="NO_SHOW">No-show</option>
          </select>
        </label>
        <label>
          Pick-up from
          <input type="datetime-local" {...form.register('startFrom')} />
        </label>
        <label>
          Pick-up to
          <input type="datetime-local" {...form.register('startTo')} />
          <span className="field-error">{form.formState.errors.startTo?.message}</span>
        </label>
        <button className="button button-primary" type="submit">
          Apply filters
        </button>
      </form>

      {reservationsQuery.isLoading && <div className="panel">Loading reservations…</div>}
      {reservationsQuery.isError && (
        <div className="error-panel">{reservationsQuery.error.message}</div>
      )}
      {completeMutation.isError && (
        <div className="error-panel">{completeMutation.error.message}</div>
      )}

      <section className="table-card">
        <table className="fleet-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Vehicle</th>
              <th>Rental</th>
              <th>Status</th>
              <th>Price</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {reservationsQuery.data?.map((reservation) => {
              const canPickup =
                reservation.status === 'CONFIRMED' &&
                reservation.pickupAt === null &&
                new Date(reservation.startAt).getTime() <= Date.now() &&
                new Date(reservation.endAt).getTime() > Date.now();
              const canReturn = reservation.status === 'CONFIRMED' && reservation.pickupAt !== null;
              const canNoShow =
                reservation.status === 'CONFIRMED' &&
                reservation.pickupAt === null &&
                new Date(reservation.startAt).getTime() <= Date.now();

              return (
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
                    <span>to {formatDateTime(reservation.endAt)}</span>
                  </td>
                  <td>
                    <span className={`status status-${reservation.status.toLowerCase()}`}>
                      {reservation.status}
                    </span>
                  </td>
                  <td>{reservation.totalPrice.toLocaleString('cs-CZ')} Kč</td>
                  <td>
                    {canPickup && (
                      <button
                        className="button button-secondary"
                        type="button"
                        disabled={completeMutation.isPending}
                        onClick={() => {
                          const value = window.prompt('Pick-up odometer (km)');
                          if (value !== null && /^\d+$/.test(value)) {
                            completeMutation.mutate({
                              id: reservation.id,
                              type: 'pickup',
                              odometerKm: Number(value),
                            });
                          }
                        }}
                      >
                        Pick up
                      </button>
                    )}
                    {canReturn && (
                      <button
                        className="button button-secondary"
                        type="button"
                        disabled={completeMutation.isPending}
                        onClick={() => {
                          const value = window.prompt('Return odometer (km)');
                          if (value !== null && /^\d+$/.test(value)) {
                            completeMutation.mutate({
                              id: reservation.id,
                              type: 'return',
                              odometerKm: Number(value),
                            });
                          }
                        }}
                      >
                        Return
                      </button>
                    )}
                    {canNoShow && (
                      <button
                        className="button button-secondary"
                        type="button"
                        disabled={completeMutation.isPending}
                        onClick={() => {
                          if (window.confirm('Mark booking as no-show?')) {
                            completeMutation.mutate({ id: reservation.id, type: 'no-show' });
                          }
                        }}
                      >
                        No-show
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {reservationsQuery.data?.length === 0 && (
          <div className="panel">No reservation matches the selected filters.</div>
        )}
      </section>
    </div>
  );
}
