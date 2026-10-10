import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import type { CreateFleetVehicleInput } from '../api/fleet.api';

const createVehicleSchema = z.object({
  registrationPlate: z.string().trim().min(2).max(20),
  make: z.string().trim().min(1, 'Make is required').max(80),
  model: z.string().trim().min(1, 'Model is required').max(80),
  category: z.enum(['ECONOMY', 'COMPACT', 'SUV', 'VAN', 'PREMIUM']),
  transmission: z.enum(['MANUAL', 'AUTOMATIC']),
  fuelType: z.enum(['PETROL', 'DIESEL', 'HYBRID', 'ELECTRIC']),
  seats: z
    .string()
    .refine(
      (value) => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 20,
      'Seats must be between 1 and 20',
    ),
  dailyRate: z
    .string()
    .refine(
      (value) => value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0,
      'Enter a valid daily rate',
    ),
  status: z.enum(['AVAILABLE', 'MAINTENANCE', 'INACTIVE']),
  odometerKm: z
    .string()
    .refine(
      (value) => Number.isInteger(Number(value)) && Number(value) >= 0,
      'Enter a valid odometer',
    ),
  branchName: z.string().trim().min(1, 'Branch is required').max(120),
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

type CreateVehicleFormValues = z.infer<typeof createVehicleSchema>;

interface CreateFleetVehicleFormProps {
  readonly isPending: boolean;
  readonly errorMessage?: string;
  readonly onCreate: (input: CreateFleetVehicleInput) => void;
}

export function CreateFleetVehicleForm({
  isPending,
  errorMessage,
  onCreate,
}: CreateFleetVehicleFormProps) {
  const form = useForm<CreateVehicleFormValues>({
    resolver: zodResolver(createVehicleSchema),
    defaultValues: {
      registrationPlate: '',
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

  const submit = form.handleSubmit((values) => {
    onCreate({
      registrationPlate: values.registrationPlate.trim(),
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
      latitude: values.latitude === '' ? undefined : Number(values.latitude),
      longitude: values.longitude === '' ? undefined : Number(values.longitude),
    });
  });

  return (
    <form
      className="form-card stack-md"
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <div>
        <p className="eyebrow">Fleet administration</p>
        <h2>Add vehicle</h2>
      </div>
      <div className="form-grid">
        <label>
          Registration plate
          <input {...form.register('registrationPlate')} />
          <span className="field-error">{form.formState.errors.registrationPlate?.message}</span>
        </label>
        <label>
          Make
          <input {...form.register('make')} />
          <span className="field-error">{form.formState.errors.make?.message}</span>
        </label>
        <label>
          Model
          <input {...form.register('model')} />
          <span className="field-error">{form.formState.errors.model?.message}</span>
        </label>
        <label>
          Category
          <select {...form.register('category')}>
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
            <option value="MANUAL">Manual</option>
            <option value="AUTOMATIC">Automatic</option>
          </select>
        </label>
        <label>
          Fuel
          <select {...form.register('fuelType')}>
            <option value="PETROL">Petrol</option>
            <option value="DIESEL">Diesel</option>
            <option value="HYBRID">Hybrid</option>
            <option value="ELECTRIC">Electric</option>
          </select>
        </label>
        <label>
          Seats
          <input inputMode="numeric" {...form.register('seats')} />
          <span className="field-error">{form.formState.errors.seats?.message}</span>
        </label>
        <label>
          Daily rate (CZK)
          <input inputMode="decimal" {...form.register('dailyRate')} />
          <span className="field-error">{form.formState.errors.dailyRate?.message}</span>
        </label>
        <label>
          Odometer (km)
          <input inputMode="numeric" {...form.register('odometerKm')} />
          <span className="field-error">{form.formState.errors.odometerKm?.message}</span>
        </label>
        <label>
          Branch
          <input {...form.register('branchName')} />
          <span className="field-error">{form.formState.errors.branchName?.message}</span>
        </label>
        <label>
          Status
          <select {...form.register('status')}>
            <option value="AVAILABLE">Available</option>
            <option value="MAINTENANCE">Maintenance</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </label>
        <label>
          Latitude
          <input inputMode="decimal" {...form.register('latitude')} />
          <span className="field-error">{form.formState.errors.latitude?.message}</span>
        </label>
        <label>
          Longitude
          <input inputMode="decimal" {...form.register('longitude')} />
          <span className="field-error">{form.formState.errors.longitude?.message}</span>
        </label>
      </div>
      {errorMessage !== undefined && <div className="error-panel">{errorMessage}</div>}
      <button className="button button-primary" type="submit" disabled={isPending}>
        {isPending ? 'Adding vehicle…' : 'Add vehicle'}
      </button>
    </form>
  );
}
