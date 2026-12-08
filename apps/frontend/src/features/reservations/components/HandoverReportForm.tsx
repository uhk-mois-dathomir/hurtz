import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { ConfirmDialog } from '../../../shared/components/ConfirmDialog';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { useT } from '../../../shared/i18n/translate';
import {
  submitHandoverReport,
  type HandoverReportInput,
  type HandoverStage,
} from '../api/reservations.api';
import { INSPECTION_ITEMS, INSPECTION_LABELS } from '../schemas/inspection-items';

const MAX_NOTES_LENGTH = 2000;

const reportSchema = z
  .object({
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
    conditionNotes: z.string().max(MAX_NOTES_LENGTH),
    // One boolean per item, so each checkbox is an independent field.
    inspection: z.object({
      EXTERIOR_WITHOUT_DAMAGE: z.boolean(),
      INTERIOR_CLEAN: z.boolean(),
      LIGHTS_AND_TYRES_OK: z.boolean(),
      KEYS_AND_DOCUMENTS: z.boolean(),
    }),
  })
  .superRefine((value, context) => {
    // An unticked item means something was found; the server requires it to be described.
    if (
      INSPECTION_ITEMS.some((item) => !value.inspection[item]) &&
      value.conditionNotes.trim() === ''
    ) {
      context.addIssue({
        code: 'custom',
        path: ['conditionNotes'],
        message: 'Describe what was found for every unticked item',
      });
    }
  });

type ReportFormValues = z.infer<typeof reportSchema>;

const STAGE_COPY: Readonly<
  Record<HandoverStage, { readonly title: string; readonly hint: string; readonly submit: string }>
> = {
  PICKUP: {
    title: 'Report the car at pick-up',
    hint: 'Walk around the car before you drive off and record what you see. Your report is kept with the reservation.',
    submit: 'Send pick-up report',
  },
  RETURN: {
    title: 'Report the car at return',
    hint: 'Record the condition and the readings when you give the car back. Your report is kept with the reservation.',
    submit: 'Send return report',
  },
};

function toReportInput(stage: HandoverStage, values: ReportFormValues): HandoverReportInput {
  const conditionNotes = values.conditionNotes.trim();
  return {
    stage,
    odometerKm: Number(values.odometerKm),
    fuelPercent: values.fuelPercent === '' ? undefined : Number(values.fuelPercent),
    checklist: INSPECTION_ITEMS.filter((item) => values.inspection[item]),
    conditionNotes: conditionNotes === '' ? undefined : conditionNotes,
  };
}

interface HandoverReportFormProps {
  readonly reservationId: string;
  readonly stage: HandoverStage;
  /** Staff reading at pick-up, offered as the starting value. */
  readonly odometerHint: number | null;
  readonly isElectric: boolean;
}

/**
 * The customer's own record of a hand-over: odometer, fuel, an inspection
 * checklist and notes. It cannot be edited afterwards, so sending is confirmed.
 */
export function HandoverReportForm({
  reservationId,
  stage,
  odometerHint,
  isElectric,
}: HandoverReportFormProps) {
  const tr = useT();
  const queryClient = useQueryClient();
  const copy = STAGE_COPY[stage];
  const [pendingReport, setPendingReport] = useState<HandoverReportInput>();
  const form = useForm<ReportFormValues>({
    resolver: zodResolver(reportSchema),
    defaultValues: {
      odometerKm: odometerHint === null || stage === 'RETURN' ? '' : String(odometerHint),
      fuelPercent: '',
      conditionNotes: '',
      inspection: {
        EXTERIOR_WITHOUT_DAMAGE: false,
        INTERIOR_CLEAN: false,
        LIGHTS_AND_TYRES_OK: false,
        KEYS_AND_DOCUMENTS: false,
      },
    },
  });
  const submission = useMutation({
    mutationFn: (input: HandoverReportInput) => submitHandoverReport(reservationId, input),
    onSettled: () => setPendingReport(undefined),
    onSuccess: () => invalidateRentalData(queryClient),
  });

  return (
    <form
      noValidate
      className="wa-stack wa-gap-m"
      onSubmit={(event) => {
        void form.handleSubmit((values) => setPendingReport(toReportInput(stage, values)))(event);
      }}
    >
      <div className="wa-stack wa-gap-2xs">
        <h3>{tr(copy.title)}</h3>
        <p className="muted">{tr(copy.hint)}</p>
      </div>
      <div className="form-grid">
        <label>
          {tr('Odometer (km)')}
          <input inputMode="numeric" {...form.register('odometerKm')} />
          <span className="field-error">{tr(form.formState.errors.odometerKm?.message ?? '')}</span>
        </label>
        <label>
          {tr(isElectric ? 'Charge level (%)' : 'Fuel level (%)')}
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

      <fieldset className="handover-checklist">
        <legend>{tr('Vehicle inspection')}</legend>
        {INSPECTION_ITEMS.map((item) => (
          <label key={item} className="handover-checklist-item">
            <input type="checkbox" {...form.register(`inspection.${item}`)} />
            <span>{tr(INSPECTION_LABELS[item])}</span>
          </label>
        ))}
      </fieldset>

      <label>
        {tr('Condition notes')}
        <textarea
          maxLength={MAX_NOTES_LENGTH}
          rows={4}
          placeholder={tr('Scratches, dents, missing equipment…')}
          {...form.register('conditionNotes')}
        />
        <span className="field-error">
          {tr(form.formState.errors.conditionNotes?.message ?? '')}
        </span>
      </label>

      {submission.isError && <ErrorPanel error={submission.error} />}
      <button
        className="wa-brand wa-accent wa-align-self-start"
        type="submit"
        disabled={submission.isPending}
      >
        <wa-icon name="clipboard-check"></wa-icon>
        <span>{tr(submission.isPending ? 'Saving…' : copy.submit)}</span>
      </button>

      {pendingReport !== undefined && (
        <ConfirmDialog
          title="Send this hand-over report?"
          description="The report is stored with your reservation and cannot be changed afterwards."
          confirmLabel="Send report"
          isPending={submission.isPending}
          onCancel={() => setPendingReport(undefined)}
          onConfirm={() => submission.mutate(pendingReport)}
        />
      )}
    </form>
  );
}
