import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import type { CreateFleetVehicleInput } from '../api/fleet.api';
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

const createVehicleSchema = z.object({
  registrationPlate: z.string().trim().min(2).max(20),
  vin: vinField,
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

type CreateVehicleFormValues = z.infer<typeof createVehicleSchema>;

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
] as const satisfies readonly (keyof CreateVehicleFormValues)[];

interface CreateFleetVehicleFormProps {
  readonly isPending: boolean;
  /** Rejections are awaited here so the server can mark the offending fields. */
  readonly onCreate: (input: CreateFleetVehicleInput) => Promise<unknown>;
}

export function CreateFleetVehicleForm({ isPending, onCreate }: CreateFleetVehicleFormProps) {
  const tr = useT();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const form = useForm<CreateVehicleFormValues>({
    resolver: zodResolver(createVehicleSchema),
    defaultValues: {
      registrationPlate: '',
      vin: '',
      make: '',
      model: '',
      category: 'COMPACT',
      transmission: 'MANUAL',
      fuelType: 'PETROL',
      seats: '5',
      dailyRate: '1000',
      status: 'AVAILABLE',
      odometerKm: '0',
      branchName: '',
      latitude: '',
      longitude: '',
    },
  });

  const submit = form.handleSubmit(async (values) => {
    setErrorMessage(null);
    try {
      await onCreate({
        registrationPlate: values.registrationPlate.trim(),
        vin: values.vin,
        currency: 'CZK',
        make: values.make.trim(),
        model: values.model.trim(),
        category: values.category,
        transmission: values.transmission,
        fuelType: values.fuelType,
        seats: Number(values.seats),
        dailyRate: Number(values.dailyRate),
        status: values.status,
        odometerKm: Number(values.odometerKm),
        branchName: values.branchName.trim(),
        latitude: toOptionalNumber(values.latitude),
        longitude: toOptionalNumber(values.longitude),
      });
      form.reset();
    } catch (error: unknown) {
      const assigned = splitServerFieldErrors(error, SERVER_FIELDS);
      for (const field of assigned.fields) {
        form.setError(field.name, { type: 'server', message: field.message });
      }
      setErrorMessage(summarizeServerError(error, assigned));
    }
  });

  return (
    <wa-card>
      <form
        className="wa-stack wa-gap-m"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <div>
          <p className="eyebrow">{tr('Fleet administration')}</p>
          <h2>{tr('Add vehicle')}</h2>
        </div>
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
            <input
              maxLength={17}
              placeholder="TMBJG7NE7L0123456"
              autoComplete="off"
              {...form.register('vin')}
            />
            <span className="field-error">{tr(form.formState.errors.vin?.message ?? '')}</span>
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
            {tr('Daily rate (CZK)')}
            <input inputMode="decimal" {...form.register('dailyRate')} />
            <span className="field-error">
              {tr(form.formState.errors.dailyRate?.message ?? '')}
            </span>
          </label>
          <label>
            {tr('Odometer (km)')}
            <input inputMode="numeric" {...form.register('odometerKm')} />
            <span className="field-error">
              {tr(form.formState.errors.odometerKm?.message ?? '')}
            </span>
          </label>
          <label>
            {tr('Branch')}
            <input {...form.register('branchName')} />
            <span className="field-error">
              {tr(form.formState.errors.branchName?.message ?? '')}
            </span>
          </label>
          <label>
            {tr('Status')}
            <select {...form.register('status')}>
              {EDITABLE_STATUS_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {tr(label)}
                </option>
              ))}
            </select>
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
        <button className="wa-brand wa-filled" type="submit" disabled={isPending}>
          <wa-icon name="plus"></wa-icon>
          <span>{tr(isPending ? 'Adding vehicle…' : 'Add vehicle')}</span>
        </button>
      </form>
    </wa-card>
  );
}
