import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';

import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import { createFleetVehicle, getFleet, updateFleetVehicle } from '../api/fleet.api';
import { CreateFleetVehicleForm } from '../components/CreateFleetVehicleForm';
import { FleetMap } from '../components/FleetMap';

const FLEET_PAGE_SIZE = 100;

const fleetUpdateSchema = z.object({
  odometerKm: z
    .string()
    .min(1, 'Odometer is required')
    .refine(
      (value) => Number.isInteger(Number(value)) && Number(value) >= 0,
      'Enter a valid odometer',
    ),
  status: z.enum(['AVAILABLE', 'RENTED', 'MAINTENANCE', 'INACTIVE']),
  latitude: z
    .string()
    .refine(
      (value) => value === '' || (Number(value) >= -90 && Number(value) <= 90),
      'Invalid latitude',
    ),
  longitude: z
    .string()
    .refine(
      (value) => value === '' || (Number(value) >= -180 && Number(value) <= 180),
      'Invalid longitude',
    ),
});

type FleetUpdateForm = z.infer<typeof fleetUpdateSchema>;

const UPDATE_SERVER_FIELDS = [
  'odometerKm',
  'status',
  'latitude',
  'longitude',
] as const satisfies readonly (keyof FleetUpdateForm)[];

export function FleetPage() {
  const queryClient = useQueryClient();
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>();
  const fleetQuery = useQuery({
    queryKey: ['fleet'],
    queryFn: () => getFleet({ limit: FLEET_PAGE_SIZE }),
  });

  const selectedVehicle = fleetQuery.data?.items.find(
    (vehicle) => vehicle.id === selectedVehicleId,
  );

  const form = useForm<FleetUpdateForm>({
    resolver: zodResolver(fleetUpdateSchema),
    defaultValues: {
      odometerKm: '0',
      status: 'AVAILABLE',
      latitude: '',
      longitude: '',
    },
  });

  useEffect(() => {
    if (selectedVehicle === undefined) return;
    form.reset({
      odometerKm: String(selectedVehicle.odometerKm),
      status: selectedVehicle.status,
      latitude: selectedVehicle.latitude === null ? '' : String(selectedVehicle.latitude),
      longitude: selectedVehicle.longitude === null ? '' : String(selectedVehicle.longitude),
    });
  }, [form, selectedVehicle]);

  const updateMutation = useMutation({
    mutationFn: (value: FleetUpdateForm) => {
      if (selectedVehicle === undefined) throw new Error('Select a vehicle first');
      return updateFleetVehicle(selectedVehicle.id, {
        odometerKm: Number(value.odometerKm),
        status: value.status,
        latitude: value.latitude === '' ? undefined : Number(value.latitude),
        longitude: value.longitude === '' ? undefined : Number(value.longitude),
      });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fleet'] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
      ]);
    },
  });

  const [updateError, setUpdateError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: createFleetVehicle,
    onSuccess: async (vehicle) => {
      setSelectedVehicleId(vehicle.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fleet'] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-branches'] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
      ]);
    },
  });

  if (fleetQuery.isLoading) return <div className="panel">Loading fleet…</div>;
  if (fleetQuery.isError) return <div className="error-panel">{fleetQuery.error.message}</div>;

  const vehicles = fleetQuery.data?.items ?? [];

  return (
    <div className="stack-lg">
      <section className="fleet-header">
        <div>
          <p className="eyebrow">Admin · Fleet management</p>
          <h1>Fleet overview</h1>
          <p className="muted">Location, availability state and current odometer in one place.</p>
        </div>
        <div className="fleet-kpis">
          <div>
            <strong>{vehicles.length}</strong>
            <span>vehicles</span>
          </div>
          <div>
            <strong>{vehicles.filter((vehicle) => vehicle.status === 'AVAILABLE').length}</strong>
            <span>available</span>
          </div>
          <div>
            <strong>{vehicles.filter((vehicle) => vehicle.status === 'MAINTENANCE').length}</strong>
            <span>maintenance</span>
          </div>
        </div>
      </section>

      <CreateFleetVehicleForm
        isPending={createMutation.isPending}
        onCreate={(input) => createMutation.mutateAsync(input)}
      />

      <section className="fleet-grid">
        <div className="map-card">
          <FleetMap
            vehicles={vehicles}
            selectedVehicleId={selectedVehicleId}
            onSelect={setSelectedVehicleId}
          />
        </div>
        <aside className="fleet-editor">
          {selectedVehicle === undefined ? (
            <div className="empty-selection">
              <p className="eyebrow">Vehicle editor</p>
              <h2>Select a car</h2>
              <p className="muted">Choose a row or a point on the map to update its fleet data.</p>
            </div>
          ) : (
            <form
              className="stack-md"
              onSubmit={(event) => {
                void form.handleSubmit(async (value) => {
                  setUpdateError(null);
                  try {
                    await updateMutation.mutateAsync(value);
                  } catch (error: unknown) {
                    const assigned = splitServerFieldErrors(error, UPDATE_SERVER_FIELDS);
                    for (const field of assigned.fields) {
                      form.setError(field.name, { type: 'server', message: field.message });
                    }
                    setUpdateError(summarizeServerError(error, assigned));
                  }
                })(event);
              }}
            >
              <div>
                <p className="eyebrow">Vehicle editor</p>
                <h2>
                  {selectedVehicle.make} {selectedVehicle.model}
                </h2>
                <p className="muted">{selectedVehicle.branchName}</p>
              </div>
              <label>
                Odometer (km)
                <input type="number" min="0" {...form.register('odometerKm')} />
                <span className="field-error">{form.formState.errors.odometerKm?.message}</span>
              </label>
              <label>
                Status
                <select {...form.register('status')}>
                  <option value="AVAILABLE">Available</option>
                  <option value="RENTED" disabled>
                    Rented (managed by pick-up)
                  </option>
                  <option value="MAINTENANCE">Maintenance</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </label>
              <div className="form-grid">
                <label>
                  Latitude
                  <input inputMode="decimal" {...form.register('latitude')} />
                </label>
                <label>
                  Longitude
                  <input inputMode="decimal" {...form.register('longitude')} />
                </label>
              </div>
              {updateError !== null && <div className="error-panel">{updateError}</div>}
              {updateMutation.isSuccess && <div className="success-inline">Fleet data saved.</div>}
              <button
                className="button button-primary"
                type="submit"
                disabled={updateMutation.isPending}
              >
                {updateMutation.isPending ? 'Saving…' : 'Save vehicle'}
              </button>
            </form>
          )}
        </aside>
      </section>

      <section className="table-card">
        <table className="fleet-table">
          <thead>
            <tr>
              <th>Vehicle</th>
              <th>Branch</th>
              <th>Status</th>
              <th>Odometer</th>
              <th>Rate</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {vehicles.map((vehicle) => (
              <tr
                key={vehicle.id}
                className={vehicle.id === selectedVehicleId ? 'is-selected' : undefined}
                onClick={() => setSelectedVehicleId(vehicle.id)}
              >
                <td>
                  <strong>
                    {vehicle.make} {vehicle.model}
                  </strong>
                  <span>{vehicle.category}</span>
                </td>
                <td>{vehicle.branchName}</td>
                <td>
                  <span className={`status status-${vehicle.status.toLowerCase()}`}>
                    {vehicle.status}
                  </span>
                </td>
                <td>{vehicle.odometerKm.toLocaleString('cs-CZ')} km</td>
                <td>{vehicle.dailyRate.toLocaleString('cs-CZ')} Kč/day</td>
                <td>
                  <Link className="button button-secondary" to={`/admin/fleet/${vehicle.id}`}>
                    Open
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
