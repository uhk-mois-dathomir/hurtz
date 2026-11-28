import { formText } from '../../../shared/utils/form-data';
import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { queryKeys } from '../../../shared/api/query-keys';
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
import { StatusTag } from '../../../shared/components/StatusTag';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import { getBranches } from '../../branches';
import {
  createFleetVehicle,
  getFleet,
  getFleetMap,
  getFleetVehicle,
  updateFleetVehicle,
  type FleetQuery,
} from '../api/fleet.api';
import { CreateFleetVehicleForm } from '../components/CreateFleetVehicleForm';
import { FleetMap } from '../components/FleetMap';
import {
  EDITABLE_STATUS_OPTIONS,
  editableStatusField,
  integerField,
  optionalCoordinateField,
  toOptionalNumber,
} from '../components/vehicle-fields';
import { PageHeader } from '../../../shared/components/PageHeader';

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
  const [filters, setFilters] = useState<FleetQuery>({});
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>();
  // The overview is what an operator comes for; creating a car is a deliberate step.
  const [isCreateOpen, setCreateOpen] = useState(false);
  const fleetQuery = useQuery({
    queryKey: [queryKeys.fleet, filters, page],
    queryFn: () => getFleet({ ...filters, page, limit: FLEET_PAGE_SIZE }),
  });
  const branchesQuery = useQuery({
    queryKey: [queryKeys.branches],
    queryFn: getBranches,
  });

  const mapQuery = useQuery({
    queryKey: [queryKeys.fleetMap, filters],
    queryFn: () => getFleetMap(filters),
  });
  const selectedQuery = useQuery({
    queryKey: [queryKeys.fleetVehicle, selectedVehicleId],
    queryFn: () => getFleetVehicle(selectedVehicleId ?? ''),
    enabled: selectedVehicleId !== undefined,
  });
  const selectedVehicle = selectedQuery.data;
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
      await invalidateRentalData(queryClient);
    },
  });

  const [updateFailure, setUpdateFailure] = useState<unknown>(null);
  const updateError = summarizeServerError(
    updateFailure,
    splitServerFieldErrors(updateFailure, UPDATE_SERVER_FIELDS),
  );

  const createMutation = useMutation({
    mutationFn: createFleetVehicle,
    onSuccess: async (vehicle) => {
      setSelectedVehicleId(vehicle.id);
      setCreateOpen(false);
      await invalidateRentalData(queryClient);
    },
  });

  const fleetPage = fleetQuery.data;
  const vehicles = fleetPage?.items ?? [];

  return (
    <div className="wa-stack wa-gap-xl">
      <PageHeader
        title={tr('Fleet overview')}
        description={tr('Location, availability state and current odometer in one place.')}
      >
        <button
          className="wa-brand wa-accent"
          type="button"
          aria-expanded={isCreateOpen}
          aria-controls="create-vehicle-form"
          onClick={() => setCreateOpen((open) => !open)}
        >
          <wa-icon name={isCreateOpen ? 'xmark' : 'plus'}></wa-icon>
          <span>{tr(isCreateOpen ? 'Close new vehicle form' : 'Add vehicle')}</span>
        </button>
        <wa-tag variant="neutral" appearance="filled" pill>
          {fleetPage?.total ?? 0} {tr('vehicles')}
        </wa-tag>
        <wa-tag variant="success" appearance="filled" pill>
          {mapQuery.data?.filter((vehicle) => vehicle.status === 'AVAILABLE').length ?? 0}{' '}
          {tr('available in filtered fleet')}
        </wa-tag>
        <wa-tag variant="warning" appearance="filled" pill>
          {mapQuery.data?.filter((vehicle) => vehicle.status === 'MAINTENANCE').length ?? 0}{' '}
          {tr('maintenance in filtered fleet')}
        </wa-tag>
      </PageHeader>

      <wa-card>
        <form
          noValidate
          className="filter-form"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const status = data.get('status');
            setFilters({
              query: formText(data, 'query').trim(),
              branch: formText(data, 'branch'),
              status:
                status === 'AVAILABLE' ||
                status === 'RENTED' ||
                status === 'MAINTENANCE' ||
                status === 'INACTIVE'
                  ? status
                  : undefined,
            });
            setPage(1);
            setSelectedVehicleId(undefined);
          }}
        >
          <div className="filter-grid">
            <label>
              {tr('Search')}
              <input name="query" maxLength={120} placeholder={tr('Make, model, plate or VIN')} />
            </label>
            <label>
              {tr('Branch')}
              <select name="branch">
                <option value="">{tr('All')}</option>
                {branchesQuery.data?.map((branch) => (
                  <option key={branch.id} value={branch.name}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {tr('Status')}
              <select name="status">
                <option value="">{tr('All')}</option>
                {(['AVAILABLE', 'RENTED', 'MAINTENANCE', 'INACTIVE'] as const).map((status) => (
                  <option key={status} value={status}>
                    {tr(status)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button className="wa-brand wa-accent" type="submit">
            {tr('Apply filters')}
          </button>
        </form>
      </wa-card>
      {isCreateOpen && (
        <section id="create-vehicle-form">
          <CreateFleetVehicleForm
            branches={branchesQuery.data ?? []}
            isBranchesLoading={branchesQuery.isPending}
            hasBranchesError={branchesQuery.isError}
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
          <section className="fleet-layout">
            <wa-card>
              <p slot="header" className="muted">
                {tr(
                  'The map shows the entire filtered fleet. Vehicles without coordinates are listed in the table.',
                )}
              </p>
              <QueryPanel
                isPending={mapQuery.isPending}
                error={mapQuery.error}
                loadingLabel={tr('Loading fleet…')}
                onRetry={() => void mapQuery.refetch()}
              >
                <FleetMap
                  vehicles={mapQuery.data ?? []}
                  selectedVehicleId={selectedVehicleId}
                  onSelect={setSelectedVehicleId}
                />
              </QueryPanel>
            </wa-card>
            <wa-card>
              <QueryPanel
                isPending={selectedVehicleId !== undefined && selectedQuery.isPending}
                error={selectedQuery.error}
                loadingLabel={tr('Loading vehicle…')}
                onRetry={() => void selectedQuery.refetch()}
              >
                {selectedVehicle === undefined ? (
                  <div className="wa-stack wa-gap-2xs">
                    <h2>{tr('Select a car')}</h2>
                    <p className="muted">
                      {tr(
                        'Choose a vehicle in the table or a point on the map to update its fleet data.',
                      )}
                    </p>
                  </div>
                ) : (
                  <form
                    noValidate
                    className="wa-stack wa-gap-m"
                    onSubmit={(event) => {
                      void form.handleSubmit(async (value) => {
                        setUpdateFailure(null);
                        try {
                          await updateMutation.mutateAsync(value);
                        } catch (error: unknown) {
                          const assigned = splitServerFieldErrors(
                            error,
                            UPDATE_SERVER_FIELDS,
                            'en',
                          );
                          for (const field of assigned.fields) {
                            form.setError(field.name, { type: 'server', message: field.message });
                          }
                          setUpdateFailure(error);
                        }
                      })(event);
                    }}
                  >
                    <div>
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
                          {tr('Rented. The return workflow clears this state.')}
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
                      <wa-callout variant="danger" role="alert">
                        <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
                        {updateError}
                      </wa-callout>
                    )}
                    {updateMutation.isSuccess && !form.formState.isDirty && (
                      <wa-callout variant="success" role="status">
                        <wa-icon slot="icon" name="circle-check"></wa-icon>
                        {tr('Fleet data saved.')}
                      </wa-callout>
                    )}
                    <div className="wa-cluster wa-gap-s">
                      <button
                        className="wa-brand wa-accent"
                        type="submit"
                        disabled={updateMutation.isPending}
                      >
                        <wa-icon name="floppy-disk"></wa-icon>
                        <span>{tr(updateMutation.isPending ? 'Saving…' : 'Save vehicle')}</span>
                      </button>
                      <Link
                        className="wa-button wa-neutral wa-outlined"
                        to={`/admin/fleet/${selectedVehicle.id}`}
                      >
                        {tr('Full detail')}
                      </Link>
                    </div>
                  </form>
                )}
              </QueryPanel>
            </wa-card>
          </section>

          <section className="wa-stack wa-gap-m">
            {vehicles.length === 0 && (
              <wa-callout>{tr('No vehicles match these filters.')}</wa-callout>
            )}
            <wa-scroller>
              <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
                <thead>
                  <tr>
                    <th>{tr('Vehicle')}</th>
                    <th>{tr('Branch')}</th>
                    <th>{tr('Status')}</th>
                    <th>{tr('Odometer')}</th>
                    <th>{tr('Rate')}</th>
                    <th aria-label={tr('Actions')} />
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
                        <span className="cell-sub">{tr(vehicle.category)}</span>
                      </td>
                      <td>{vehicle.branchName}</td>
                      <td>
                        <StatusTag status={vehicle.status} />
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
                        <div className="wa-cluster wa-gap-s">
                          <button
                            className="wa-neutral wa-outlined"
                            type="button"
                            aria-pressed={vehicle.id === selectedVehicleId}
                            onClick={() => setSelectedVehicleId(vehicle.id)}
                          >
                            {tr(vehicle.id === selectedVehicleId ? 'Selected' : 'Select')}
                          </button>
                          <Link
                            className="wa-button wa-neutral wa-outlined"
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
            </wa-scroller>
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
