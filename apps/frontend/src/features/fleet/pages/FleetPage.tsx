import { formatMoney } from '../../../shared/utils/money';
import { toFleetVehiclePatch } from '../api/fleet-updates';
import { useT } from '../../../shared/i18n/translate';
import { useLanguage } from '../../../shared/i18n/language';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';

import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import { createFleetVehicle, getFleet, updateFleetVehicle } from '../api/fleet.api';
import { CreateFleetVehicleForm } from '../components/CreateFleetVehicleForm';
import { FleetMap } from '../components/FleetMap';
import {
  EDITABLE_STATUS_OPTIONS,
  editableStatusField,
  integerField,
  optionalCoordinateField,
  toOptionalNumber,
} from '../components/vehicle-fields';

const FLEET_PAGE_SIZE = 25;

/**
 * The map-side editor covers the values an operator changes while looking at the
 * map. Everything else belongs to the vehicle page, which owns the full form.
 */
const fleetUpdateSchema = z.object({
  odometerKm: integerField(0, 2_147_483_647, 'Enter a valid odometer'),
  status: editableStatusField,
  latitude: optionalCoordinateField(90, 'Invalid latitude'),
  longitude: optionalCoordinateField(180, 'Invalid longitude'),
});

type FleetUpdateForm = z.infer<typeof fleetUpdateSchema>;

const UPDATE_SERVER_FIELDS = [
  'odometerKm',
  'status',
  'latitude',
  'longitude',
] as const satisfies readonly (keyof FleetUpdateForm)[];

export function FleetPage() {
  const tr = useT();
  const { language } = useLanguage();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>();
  // The overview is what an operator comes for; creating a car is a deliberate step.
  const [isCreateOpen, setCreateOpen] = useState(false);
  const fleetQuery = useQuery({
    queryKey: ['fleet', page],
    queryFn: () => getFleet({ page, limit: FLEET_PAGE_SIZE }),
  });

  const selectedVehicle = fleetQuery.data?.items.find(
    (vehicle) => vehicle.id === selectedVehicleId,
  );
  const isOnRental = selectedVehicle?.status === 'RENTED';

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
      status: selectedVehicle.status === 'RENTED' ? 'AVAILABLE' : selectedVehicle.status,
      latitude: selectedVehicle.latitude === null ? '' : String(selectedVehicle.latitude),
      longitude: selectedVehicle.longitude === null ? '' : String(selectedVehicle.longitude),
    });
  }, [form, selectedVehicle]);

  const updateMutation = useMutation({
    mutationFn: (value: FleetUpdateForm) => {
      if (selectedVehicle === undefined) throw new Error('Select a vehicle first');
      return updateFleetVehicle(
        selectedVehicle.id,
        toFleetVehiclePatch(selectedVehicle, {
          odometerKm: Number(value.odometerKm),
          // Only the return workflow may clear RENTED, so a rented car keeps its state.
          ...(selectedVehicle.status === 'RENTED' ? {} : { status: value.status }),
          latitude: toOptionalNumber(value.latitude),
          longitude: toOptionalNumber(value.longitude),
        }),
      );
    },
    onSuccess: async (vehicle, submitted) => {
      // Re-baselining the form keeps "saved" tied to the values actually stored.
      form.reset(submitted);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fleet'] }),
        queryClient.invalidateQueries({ queryKey: ['fleet-vehicle', vehicle.id] }),
        queryClient.invalidateQueries({ queryKey: ['fleet-vehicle-history', vehicle.id] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle', vehicle.id] }),
        queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
      ]);
    },
  });

  const [updateError, setUpdateError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: createFleetVehicle,
    onSuccess: async (vehicle) => {
      setSelectedVehicleId(vehicle.id);
      setCreateOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fleet'] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-branches'] }),
        queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] }),
      ]);
    },
  });

  const fleetPage = fleetQuery.data;
  const vehicles = fleetPage?.items ?? [];

  return (
    <div className="stack-lg">
      <section className="fleet-header">
        <div>
          <p className="eyebrow">{tr('Admin · Fleet management')}</p>
          <h1>{tr('Fleet overview')}</h1>
          <p className="muted">
            {tr('Location, availability state and current odometer in one place.')}
          </p>
        </div>
        <div className="card-actions">
          <button
            className="button button-primary"
            type="button"
            aria-expanded={isCreateOpen}
            aria-controls="create-vehicle-form"
            onClick={() => setCreateOpen((open) => !open)}
          >
            {tr(isCreateOpen ? 'Close new vehicle form' : 'Add vehicle')}
          </button>
        </div>
        <div className="fleet-kpis">
          <div>
            <strong>{fleetPage?.total ?? 0}</strong>
            <span>{tr('vehicles')}</span>
          </div>
          <div>
            <strong>{vehicles.filter((vehicle) => vehicle.status === 'AVAILABLE').length}</strong>
            <span>{tr('available on this page')}</span>
          </div>
          <div>
            <strong>{vehicles.filter((vehicle) => vehicle.status === 'MAINTENANCE').length}</strong>
            <span>{tr('maintenance on this page')}</span>
          </div>
        </div>
      </section>

      {isCreateOpen && (
        <section id="create-vehicle-form">
          <CreateFleetVehicleForm
            isPending={createMutation.isPending}
            onCreate={(input) => createMutation.mutateAsync(input)}
          />
        </section>
      )}

      <QueryPanel
        isPending={fleetQuery.isPending}
        error={fleetQuery.error}
        loadingLabel={tr('Loading fleet…')}
        onRetry={() => void fleetQuery.refetch()}
        isRetrying={fleetQuery.isFetching}
      >
        <>
          <section className="fleet-grid">
            <div className="map-card">
              <p className="scope-note">
                {tr(
                  'The map plots the vehicles on the current page only. Use the pagination below the table to reach the rest of the fleet.',
                )}
              </p>
              <FleetMap
                vehicles={vehicles}
                selectedVehicleId={selectedVehicleId}
                onSelect={setSelectedVehicleId}
              />
            </div>
            <aside className="fleet-editor">
              {selectedVehicle === undefined ? (
                <div className="empty-selection">
                  <p className="eyebrow">{tr('Vehicle editor')}</p>
                  <h2>{tr('Select a car')}</h2>
                  <p className="muted">
                    {tr(
                      'Choose a vehicle in the table or a point on the map to update its fleet data.',
                    )}
                  </p>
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
                    <p className="eyebrow">{tr('Vehicle editor')}</p>
                    <h2>
                      {selectedVehicle.make} {selectedVehicle.model}
                    </h2>
                    <p className="muted">{selectedVehicle.branchName}</p>
                  </div>
                  <label>
                    {tr('Odometer (km)')}
                    <input
                      type="number"
                      min="0"
                      readOnly={isOnRental}
                      {...form.register('odometerKm')}
                    />
                    <span className="field-error">
                      {tr(form.formState.errors.odometerKm?.message ?? '')}
                    </span>
                  </label>
                  <label>
                    {tr('Status')}
                    <select disabled={isOnRental} {...form.register('status')}>
                      {EDITABLE_STATUS_OPTIONS.map(([value, label]) => (
                        <option key={value} value={value}>
                          {tr(label)}
                        </option>
                      ))}
                    </select>
                    {isOnRental && (
                      <span className="muted">
                        {tr('Rented — cleared by the return workflow.')}
                      </span>
                    )}
                  </label>
                  <div className="form-grid">
                    <label>
                      {tr('Latitude')}
                      <input inputMode="decimal" {...form.register('latitude')} />
                      <span className="field-error">
                        {tr(form.formState.errors.latitude?.message ?? '')}
                      </span>
                    </label>
                    <label>
                      {tr('Longitude')}
                      <input inputMode="decimal" {...form.register('longitude')} />
                      <span className="field-error">
                        {tr(form.formState.errors.longitude?.message ?? '')}
                      </span>
                    </label>
                  </div>
                  {updateError !== null && (
                    <div className="error-panel" role="alert">
                      {updateError}
                    </div>
                  )}
                  {updateMutation.isSuccess && !form.formState.isDirty && (
                    <div className="success-inline" role="status">
                      {tr('Fleet data saved.')}
                    </div>
                  )}
                  <div className="card-actions">
                    <button
                      className="button button-primary"
                      type="submit"
                      disabled={updateMutation.isPending}
                    >
                      {tr(updateMutation.isPending ? 'Saving…' : 'Save vehicle')}
                    </button>
                    <Link
                      className="button button-secondary"
                      to={`/admin/fleet/${selectedVehicle.id}`}
                    >
                      {tr('Full detail')}
                    </Link>
                  </div>
                </form>
              )}
            </aside>
          </section>

          <section className="table-card stack-md">
            <div className="table-scroll">
              <table className="fleet-table">
                <thead>
                  <tr>
                    <th>{tr('Vehicle')}</th>
                    <th>{tr('Branch')}</th>
                    <th>{tr('Status')}</th>
                    <th>{tr('Odometer')}</th>
                    <th>{tr('Rate')}</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {vehicles.map((vehicle) => (
                    <tr
                      key={vehicle.id}
                      className={vehicle.id === selectedVehicleId ? 'is-selected' : undefined}
                    >
                      <td>
                        <strong>
                          {vehicle.make} {vehicle.model}
                        </strong>
                        <span>{tr(vehicle.category)}</span>
                      </td>
                      <td>{vehicle.branchName}</td>
                      <td>
                        <span className={`status status-${vehicle.status.toLowerCase()}`}>
                          {tr(vehicle.status)}
                        </span>
                      </td>
                      <td>
                        {vehicle.odometerKm.toLocaleString(language === 'cs' ? 'cs-CZ' : 'en-GB')}{' '}
                        km
                      </td>
                      <td>
                        {formatMoney(vehicle.dailyRate, vehicle.currency)}
                        {tr('/ day')}
                      </td>
                      <td>
                        <div className="card-actions">
                          <button
                            className="button button-secondary"
                            type="button"
                            aria-pressed={vehicle.id === selectedVehicleId}
                            onClick={() => setSelectedVehicleId(vehicle.id)}
                          >
                            {tr(vehicle.id === selectedVehicleId ? 'Selected' : 'Select')}
                          </button>
                          <Link
                            className="button button-secondary"
                            to={`/admin/fleet/${vehicle.id}`}
                          >
                            {tr('Open')}
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {fleetPage !== undefined && (
              <Pagination
                page={fleetPage.page}
                limit={fleetPage.limit}
                total={fleetPage.total}
                hasMore={fleetPage.hasMore}
                onPageChange={setPage}
              />
            )}
          </section>
        </>
      </QueryPanel>
    </div>
  );
}
