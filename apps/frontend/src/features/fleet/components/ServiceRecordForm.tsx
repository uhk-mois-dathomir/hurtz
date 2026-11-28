import { moneyInput } from '../../../shared/schemas/money-input';
import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import { formatDateTime } from '../../../shared/utils/date';
import type { VehicleBlock } from '../../reservations/api/reservation-admin.api';
import { createServiceRecord } from '../api/fleet.api';

const serviceSchema = z.object({
  completedAt: z.string().min(1, 'Completion time is required'),
  result: z.string().trim().min(1, 'Describe the result').max(2000),
  provider: z.string().max(120),
  cost: moneyInput(0, 'Cost must be between 0 and 99,999,999.99'),
  odometerKm: z
    .string()
    .refine(
      (value) => Number.isInteger(Number(value)) && Number(value) >= 0,
      'Enter a whole number of kilometres',
    ),
  vehicleBlockId: z.string(),
});

type ServiceFormValues = z.infer<typeof serviceSchema>;

const SERVER_FIELDS = [
  'completedAt',
  'result',
  'provider',
  'cost',
  'odometerKm',
  'vehicleBlockId',
] as const satisfies readonly (keyof ServiceFormValues)[];

interface ServiceRecordFormProps {
  readonly vehicleId: string;
  readonly blocks: readonly VehicleBlock[];
  readonly onSaved: () => Promise<void>;
}

export function ServiceRecordForm({ vehicleId, blocks, onSaved }: ServiceRecordFormProps) {
  const tr = useT();
  const [submissionError, setSubmissionError] = useState<unknown>(null);
  const errorMessage = summarizeServerError(
    submissionError,
    splitServerFieldErrors(submissionError, SERVER_FIELDS),
  );
  const form = useForm<ServiceFormValues>({
    resolver: zodResolver(serviceSchema),
    defaultValues: {
      completedAt: '',
      result: '',
      provider: '',
      cost: '0',
      odometerKm: '0',
      vehicleBlockId: '',
    },
  });

  const submit = form.handleSubmit(async (values) => {
    setSubmissionError(null);
    try {
      await createServiceRecord(vehicleId, {
        completedAt: new Date(values.completedAt).toISOString(),
        result: values.result.trim(),
        provider: values.provider === '' ? undefined : values.provider.trim(),
        cost: Number(values.cost),
        odometerKm: Number(values.odometerKm),
        vehicleBlockId: values.vehicleBlockId === '' ? undefined : values.vehicleBlockId,
      });
      form.reset();
      await onSaved();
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
        <h3>{tr('Record a service')}</h3>
        <div className="form-grid">
          <label>
            {tr('Completed at')}
            <input type="datetime-local" {...form.register('completedAt')} />
            <span className="field-error">
              {tr(form.formState.errors.completedAt?.message ?? '')}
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
            {tr('Cost')}
            <input inputMode="decimal" {...form.register('cost')} />
            <span className="field-error">{tr(form.formState.errors.cost?.message ?? '')}</span>
          </label>
          <label>
            {tr('Provider')}
            <input maxLength={120} placeholder={tr('optional')} {...form.register('provider')} />
            <span className="field-error">{tr(form.formState.errors.provider?.message ?? '')}</span>
          </label>
        </div>
        <label>
          {tr('Linked maintenance block')}
          <select {...form.register('vehicleBlockId')}>
            <option value="">{tr('None')}</option>
            {blocks.map((block) => (
              <option key={block.id} value={block.id}>
                {formatDateTime(block.startAt)} · {block.reason}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tr('Result')}
          <textarea maxLength={2000} rows={4} {...form.register('result')} />
          <span className="field-error">{tr(form.formState.errors.result?.message ?? '')}</span>
        </label>
        {errorMessage !== null && (
          <wa-callout variant="danger" role="alert">
            <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
            {errorMessage}
          </wa-callout>
        )}
        <button className="wa-brand wa-accent" type="submit" disabled={form.formState.isSubmitting}>
          <wa-icon name="floppy-disk"></wa-icon>
          <span>{tr(form.formState.isSubmitting ? 'Saving…' : 'Save service record')}</span>
        </button>
      </form>
    </wa-card>
  );
}
