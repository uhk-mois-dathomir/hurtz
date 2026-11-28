import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';

const handoverSchema = z.object({
  odometerKm: z
    .string()
    .min(1, 'Odometer is required')
    .refine(
      (value) => Number.isInteger(Number(value)) && Number(value) >= 0,
      'Enter a whole number of kilometres',
    ),
  fuelPercent: z
    .string()
    .refine(
      (value) =>
        value === '' ||
        (Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 100),
      'Fuel must be 0–100',
    ),
  conditionNotes: z.string().max(2000),
});

type HandoverFormValues = z.infer<typeof handoverSchema>;

const SERVER_FIELDS = [
  'odometerKm',
  'fuelPercent',
  'conditionNotes',
] as const satisfies readonly (keyof HandoverFormValues)[];

export interface HandoverValues {
  readonly odometerKm: number;
  readonly fuelPercent?: number;
  readonly conditionNotes?: string;
}

interface HandoverFormProps {
  readonly title: string;
  readonly submitLabel: string;
  /** Pre-fills the odometer with the last known reading. */
  readonly odometerHint: number;
  readonly minimumOdometerKm?: number;
  readonly onSubmit: (values: HandoverValues) => Promise<unknown>;
}

/** Shared pick-up and return capture: odometer, fuel level and condition notes. */
export function HandoverForm({
  title,
  submitLabel,
  odometerHint,
  minimumOdometerKm,
  onSubmit,
}: HandoverFormProps) {
  const tr = useT();
  const [submissionError, setSubmissionError] = useState<unknown>(null);
  const errorMessage = summarizeServerError(
    submissionError,
    splitServerFieldErrors(submissionError, SERVER_FIELDS),
  );
  const form = useForm<HandoverFormValues>({
    resolver: zodResolver(handoverSchema),
    defaultValues: { odometerKm: String(odometerHint), fuelPercent: '', conditionNotes: '' },
  });

  const submit = form.handleSubmit(async (values) => {
    setSubmissionError(null);
    if (minimumOdometerKm !== undefined && Number(values.odometerKm) < minimumOdometerKm) {
      form.setError('odometerKm', {
        type: 'validate',
        message: 'Cannot be lower than the pick-up reading',
      });
      return;
    }
    try {
      await onSubmit({
        odometerKm: Number(values.odometerKm),
        fuelPercent: values.fuelPercent === '' ? undefined : Number(values.fuelPercent),
        conditionNotes: values.conditionNotes === '' ? undefined : values.conditionNotes,
      });
      form.reset({ odometerKm: values.odometerKm, fuelPercent: '', conditionNotes: '' });
    } catch (error: unknown) {
      const assigned = splitServerFieldErrors(error, SERVER_FIELDS, 'en');
      for (const field of assigned.fields) {
        form.setError(field.name, { type: 'server', message: field.message });
      }
      setSubmissionError(error);
    }
  });

  return (
    <form
      noValidate
      className="wa-stack wa-gap-m"
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <h3>{title}</h3>
      <div className="form-grid">
        <label>
          {tr('Odometer (km)')}
          <input inputMode="numeric" {...form.register('odometerKm')} />
          <span className="field-error">{tr(form.formState.errors.odometerKm?.message ?? '')}</span>
        </label>
        <label>
          {tr('Fuel level (%)')}
          <input
            inputMode="numeric"
            placeholder={tr('optional')}
            {...form.register('fuelPercent')}
          />
          <span className="field-error">
            {tr(form.formState.errors.fuelPercent?.message ?? '')}
          </span>
        </label>
      </div>
      <label>
        {tr('Condition notes')}
        <textarea
          maxLength={2000}
          rows={4}
          placeholder={tr('optional')}
          {...form.register('conditionNotes')}
        />
        <span className="field-error">
          {tr(form.formState.errors.conditionNotes?.message ?? '')}
        </span>
      </label>
      {errorMessage !== null && (
        <wa-callout variant="danger" role="alert">
          <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
          {errorMessage}
        </wa-callout>
      )}
      <button className="wa-brand wa-accent" type="submit" disabled={form.formState.isSubmitting}>
        <wa-icon name="key"></wa-icon>
        <span>{form.formState.isSubmitting ? tr('Saving…') : submitLabel}</span>
      </button>
    </form>
  );
}
