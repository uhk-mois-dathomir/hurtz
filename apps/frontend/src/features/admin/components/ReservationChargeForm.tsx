import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import { createReservationCharge } from '../../reservations/api/reservation-admin.api';

const CHARGE_KINDS = ['MILEAGE', 'LATE_RETURN', 'FUEL', 'DAMAGE', 'ACCESSORY', 'OTHER'] as const;

const chargeSchema = z.object({
  kind: z.enum(CHARGE_KINDS),
  description: z.string().trim().min(1, 'Description is required').max(500),
  amount: z
    .string()
    .refine(
      (value) => Number(value) >= 0.01 && Number(value) <= 99_999_999.99,
      'Amount must be between 0.01 and 99,999,999.99',
    ),
});

type ChargeFormValues = z.infer<typeof chargeSchema>;

const SERVER_FIELDS = [
  'kind',
  'description',
  'amount',
] as const satisfies readonly (keyof ChargeFormValues)[];

interface ReservationChargeFormProps {
  readonly reservationId: string;
  readonly onSaved: () => Promise<void>;
}

export function ReservationChargeForm({ reservationId, onSaved }: ReservationChargeFormProps) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const form = useForm<ChargeFormValues>({
    resolver: zodResolver(chargeSchema),
    defaultValues: { kind: 'DAMAGE', description: '', amount: '' },
  });

  const submit = form.handleSubmit(async (values) => {
    setErrorMessage(null);
    try {
      await createReservationCharge(reservationId, {
        kind: values.kind,
        description: values.description.trim(),
        amount: Number(values.amount),
      });
      form.reset();
      await onSaved();
    } catch (error: unknown) {
      const assigned = splitServerFieldErrors(error, SERVER_FIELDS);
      for (const field of assigned.fields) {
        form.setError(field.name, { type: 'server', message: field.message });
      }
      setErrorMessage(summarizeServerError(error, assigned));
    }
  });

  return (
    <form
      className="fleet-editor stack-md"
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <h3>Add a charge</h3>
      <div className="form-grid">
        <label>
          Kind
          <select {...form.register('kind')}>
            {CHARGE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </select>
        </label>
        <label>
          Amount
          <input inputMode="decimal" {...form.register('amount')} />
          <span className="field-error">{form.formState.errors.amount?.message}</span>
        </label>
      </div>
      <label>
        Description
        <input maxLength={500} {...form.register('description')} />
        <span className="field-error">{form.formState.errors.description?.message}</span>
      </label>
      {errorMessage !== null && <div className="error-panel">{errorMessage}</div>}
      <button
        className="button button-primary"
        type="submit"
        disabled={form.formState.isSubmitting}
      >
        {form.formState.isSubmitting ? 'Saving…' : 'Record charge'}
      </button>
    </form>
  );
}
