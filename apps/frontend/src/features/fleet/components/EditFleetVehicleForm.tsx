import { toFleetVehiclePatch } from '../api/fleet-updates';
import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import type { Branch, FleetVehicle } from '../../../shared/api/types';
import type { UpdateFleetVehicleInput } from '../api/fleet.api';
import {
  CATEGORY_OPTIONS,
  EDITABLE_STATUS_OPTIONS,
  FUEL_OPTIONS,
  TRANSMISSION_OPTIONS,
  categoryField,
  decimalField,
  editableStatusField,
  fuelTypeField,
  integerField,
  optionalCoordinateField,
  toOptionalNumber,
  transmissionField,
  vinField,
} from './vehicle-fields';

const editVehicleSchema = z.object({
  registrationPlate: z.string().trim().min(2).max(20),
  // A known VIN cannot be cleared, so an empty field only means "still unknown".
  vin: z.union([z.literal(''), vinField]),
  make: z.string().trim().min(1, 'Make is required').max(80),
  model: z.string().trim().min(1, 'Model is required').max(80),
  category: categoryField,
  transmission: transmissionField,
  fuelType: fuelTypeField,
  seats: integerField(1, 20, 'Seats must be between 1 and 20'),
  dailyRate: decimalField(0, 'Enter a valid daily rate'),
  status: editableStatusField,
  odometerKm: integerField(0, 2_147_483_647, 'Enter a valid odometer'),
  branchName: z.string().trim().min(1, 'Branch is required').max(120),
  latitude: optionalCoordinateField(90, 'Invalid latitude'),
  longitude: optionalCoordinateField(180, 'Invalid longitude'),
});

type EditVehicleFormValues = z.infer<typeof editVehicleSchema>;

const SERVER_FIELDS = [
  'registrationPlate',
  'vin',
  'make',
  'model',
  'category',
  'transmission',
  'fuelType',
  'seats',
  'dailyRate',
  'status',
  'odometerKm',
  'branchName',
  'latitude',
  'longitude',
] as const satisfies readonly (keyof EditVehicleFormValues)[];

interface EditFleetVehicleFormProps {
  readonly vehicle: FleetVehicle;
  readonly branches?: readonly Branch[];
  /** Rejections are awaited here so the server can mark the offending fields. */
  readonly onSave: (input: UpdateFleetVehicleInput) => Promise<unknown>;
}

function toFormValues(vehicle: FleetVehicle): EditVehicleFormValues {
  return {
    registrationPlate: vehicle.registrationPlate,
    vin: vehicle.vin ?? '',
    make: vehicle.make,
    model: vehicle.model,
    category: vehicle.category,
    transmission: vehicle.transmission,
    fuelType: vehicle.fuelType,
    seats: String(vehicle.seats),
    dailyRate: String(vehicle.dailyRate),
    // RENTED is not offered; the field falls back to the state a return restores.
    status: vehicle.status === 'RENTED' ? 'AVAILABLE' : vehicle.status,
    odometerKm: String(vehicle.odometerKm),
    branchName: vehicle.branchName,
    latitude: vehicle.latitude === null ? '' : String(vehicle.latitude),
    longitude: vehicle.longitude === null ? '' : String(vehicle.longitude),
  };
}

export function EditFleetVehicleForm({
  vehicle,
  branches = [],
  onSave,
}: EditFleetVehicleFormProps) {
  const tr = useT();
  const [submissionError, setSubmissionError] = useState<unknown>(null);
  const errorMessage = summarizeServerError(
    submissionError,
    splitServerFieldErrors(submissionError, SERVER_FIELDS),
  );
  const [isSaved, setIsSaved] = useState(false);
  const isOnRental = vehicle.status === 'RENTED';
  const branchNames = branches.some((branch) => branch.name === vehicle.branchName)
    ? branches.map((branch) => branch.name)
    : [vehicle.branchName, ...branches.map((branch) => branch.name)];

  const form = useForm<EditVehicleFormValues>({
    resolver: zodResolver(editVehicleSchema),
    // `values` re-syncs the form whenever the query returns a newer vehicle.
    values: toFormValues(vehicle),
  });

  const submit = form.handleSubmit(async (values) => {
    setSubmissionError(null);
    setIsSaved(false);
    try {
      await onSave(
        toFleetVehiclePatch(vehicle, {
          registrationPlate: values.registrationPlate.trim(),
          ...(values.vin === '' ? {} : { vin: values.vin }),
          make: values.make.trim(),
          model: values.model.trim(),
          category: values.category,
          transmission: values.transmission,
          fuelType: values.fuelType,
          seats: Number(values.seats),
          dailyRate: Number(values.dailyRate),
          // A rented car keeps its status; only the return workflow may clear RENTED.
          ...(isOnRental ? {} : { status: values.status }),
          odometerKm: Number(values.odometerKm),
          branchName: values.branchName.trim(),
          latitude: toOptionalNumber(values.latitude),
          longitude: toOptionalNumber(values.longitude),
        }),
      );
      setIsSaved(true);
    } catch (error: unknown) {
      const assigned = splitServerFieldErrors(error, SERVER_FIELDS, 'en');
      for (const field of assigned.fields) {
        form.setError(field.name, { type: 'server', message: field.message });
      }
      setSubmissionError(error);
    }
  });

  return (
    <wa-card>
      <form
        noValidate
        className="wa-stack wa-gap-m"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <h2>{tr('Vehicle details')}</h2>
        <div className="form-grid">
          <label>
            {tr('Registration plate')}
            <input {...form.register('registrationPlate')} />
            <span className="field-error">
              {tr(form.formState.errors.registrationPlate?.message ?? '')}
            </span>
          </label>
          <label>
            VIN
            <input maxLength={17} autoComplete="off" {...form.register('vin')} />
            <span className="field-error">{tr(form.formState.errors.vin?.message ?? '')}</span>
            {vehicle.vin === null && (
              <span className="muted">{tr('Not recorded yet; it can be supplied here.')}</span>
            )}
          </label>
          <label>
            {tr('Make')}
            <input {...form.register('make')} />
            <span className="field-error">{tr(form.formState.errors.make?.message ?? '')}</span>
          </label>
          <label>
            {tr('Model')}
            <input {...form.register('model')} />
            <span className="field-error">{tr(form.formState.errors.model?.message ?? '')}</span>
          </label>
          <label>
            {tr('Category')}
            <select {...form.register('category')}>
              {CATEGORY_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {tr(label)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr('Transmission')}
            <select {...form.register('transmission')}>
              {TRANSMISSION_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {tr(label)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr('Fuel')}
            <select {...form.register('fuelType')}>
              {FUEL_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {tr(label)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr('Seats')}
            <input inputMode="numeric" {...form.register('seats')} />
            <span className="field-error">{tr(form.formState.errors.seats?.message ?? '')}</span>
          </label>
          <label>
            {tr('Daily rate')} ({vehicle.currency})
            <input inputMode="decimal" {...form.register('dailyRate')} />
            <span className="field-error">
              {tr(form.formState.errors.dailyRate?.message ?? '')}
            </span>
          </label>
          <label>
            {tr('Odometer (km)')}
            <input inputMode="numeric" readOnly={isOnRental} {...form.register('odometerKm')} />
            <span className="field-error">
              {tr(form.formState.errors.odometerKm?.message ?? '')}
            </span>
          </label>
          <label>
            {tr('Branch')}
            <select {...form.register('branchName')}>
              {branchNames.map((branchName) => (
                <option key={branchName} value={branchName}>
                  {branchName}
                </option>
              ))}
            </select>
            <span className="field-error">
              {tr(form.formState.errors.branchName?.message ?? '')}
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
              <span className="muted">{tr('Rented. The return workflow clears this state.')}</span>
            )}
          </label>
          <label>
            {tr('Latitude')}
            <input inputMode="decimal" {...form.register('latitude')} />
            <span className="field-error">{tr(form.formState.errors.latitude?.message ?? '')}</span>
          </label>
          <label>
            {tr('Longitude')}
            <input inputMode="decimal" {...form.register('longitude')} />
            <span className="field-error">
              {tr(form.formState.errors.longitude?.message ?? '')}
            </span>
          </label>
        </div>
        {errorMessage !== null && (
          <wa-callout variant="danger" role="alert">
            <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
            {errorMessage}
          </wa-callout>
        )}
        {isSaved && (
          <wa-callout variant="success">
            <wa-icon slot="icon" name="circle-check"></wa-icon>
            {tr('Vehicle saved.')}
          </wa-callout>
        )}
        <button className="wa-brand wa-accent" type="submit" disabled={form.formState.isSubmitting}>
          <wa-icon name="floppy-disk"></wa-icon>
          <span>{tr(form.formState.isSubmitting ? 'Saving…' : 'Save vehicle')}</span>
        </button>
      </form>
    </wa-card>
  );
}
