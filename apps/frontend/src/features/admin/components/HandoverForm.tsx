import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { EMPTY_VALUE } from '../../../shared/utils/format';
import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';

export const INSPECTION_ITEMS = [
  'EXTERIOR_WITHOUT_DAMAGE',
  'INTERIOR_CLEAN',
  'LIGHTS_AND_TYRES_OK',
  'KEYS_AND_DOCUMENTS',
] as const;

export type InspectionItem = (typeof INSPECTION_ITEMS)[number];

const INSPECTION_LABELS: Readonly<Record<InspectionItem, string>> = {
  EXTERIOR_WITHOUT_DAMAGE: 'Bodywork without visible damage',
  INTERIOR_CLEAN: 'Interior clean and undamaged',
  LIGHTS_AND_TYRES_OK: 'Lights and tyres in order',
  KEYS_AND_DOCUMENTS: 'Keys and vehicle documents present',
};

const wholeNumber = (message: string) =>
  z.string().refine((value) => value === '' || Number.isInteger(Number(value)), message);

const handoverSchema = z
  .object({
    odometerKm: z
      .string()
      .min(1, 'Odometer is required')
      .refine(
        (value) => Number.isInteger(Number(value)) && Number(value) >= 0,
        'Enter a whole number of kilometres',
      ),
    fuelPercent: wholeNumber('Fuel must be 0–100').refine(
      (value) => value === '' || (Number(value) >= 0 && Number(value) <= 100),
      'Fuel must be 0–100',
    ),
    conditionNotes: z.string().max(2000),
    // One boolean per item, so each checkbox is an independent field.
    inspection: z.object({
      EXTERIOR_WITHOUT_DAMAGE: z.boolean(),
      INTERIOR_CLEAN: z.boolean(),
      LIGHTS_AND_TYRES_OK: z.boolean(),
      KEYS_AND_DOCUMENTS: z.boolean(),
    }) satisfies z.ZodType<Record<InspectionItem, boolean>>,
    documentsVerified: z.boolean(),
  })
  .superRefine((value, context) => {
    // An unticked inspection item means something was found; it has to be described.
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
  readonly inspectionChecklist: InspectionItem[];
}

export interface PickupValues extends HandoverValues {
  readonly documentsVerified: true;
}

interface HandoverBaseProps {
  readonly title: string;
  readonly submitLabel: string;
  /** Pre-fills the odometer with the last known reading. */
  readonly odometerHint: number;
  readonly fuelType?: string;
  readonly isBlocked?: boolean;
  readonly blockedMessage?: string;
}

interface PickupFormProps extends HandoverBaseProps {
  readonly mode: 'pickup';
  readonly onSubmit: (values: PickupValues) => Promise<unknown>;
}

interface ReturnFormProps extends HandoverBaseProps {
  readonly mode: 'return';
  readonly pickupOdometerKm: number;
  readonly pickupFuelPercent: number | null;
  readonly onSubmit: (values: HandoverValues) => Promise<unknown>;
}

type HandoverFormProps = PickupFormProps | ReturnFormProps;

/**
 * Pick-up and return capture: odometer, fuel, a visual inspection checklist and
 * notes. At pick-up staff must also confirm the licence was checked in person,
 * because the driver profile only states that one exists.
 */
export function HandoverForm(props: HandoverFormProps) {
  const { title, submitLabel, odometerHint, fuelType, isBlocked = false, blockedMessage } = props;
  const tr = useT();
  const isElectric = fuelType === 'ELECTRIC';
  const [submissionError, setSubmissionError] = useState<unknown>(null);
  const errorMessage = summarizeServerError(
    submissionError,
    splitServerFieldErrors(submissionError, SERVER_FIELDS),
  );
  const form = useForm<HandoverFormValues>({
    resolver: zodResolver(handoverSchema),
    defaultValues: {
      odometerKm: String(odometerHint),
      fuelPercent: '',
      conditionNotes: '',
      inspection: {
        EXTERIOR_WITHOUT_DAMAGE: false,
        INTERIOR_CLEAN: false,
        LIGHTS_AND_TYRES_OK: false,
        KEYS_AND_DOCUMENTS: false,
      },
      documentsVerified: false,
    },
  });
  const [odometerKm, fuelPercent, documentsVerified] = useWatch({
    control: form.control,
    name: ['odometerKm', 'fuelPercent', 'documentsVerified'],
  });

  const submit = form.handleSubmit(async (values) => {
    setSubmissionError(null);
    const odometer = Number(values.odometerKm);
    if (props.mode === 'return' && odometer < props.pickupOdometerKm) {
      form.setError('odometerKm', {
        type: 'validate',
        message: 'Cannot be lower than the pick-up reading',
      });
      return;
    }
    if (props.mode === 'pickup' && !values.documentsVerified) {
      form.setError('documentsVerified', {
        type: 'validate',
        message: 'Confirm that the driving licence was checked in person.',
      });
      return;
    }
    const handover: HandoverValues = {
      odometerKm: odometer,
      fuelPercent: values.fuelPercent === '' ? undefined : Number(values.fuelPercent),
      conditionNotes: values.conditionNotes.trim() === '' ? undefined : values.conditionNotes,
      inspectionChecklist: INSPECTION_ITEMS.filter((item) => values.inspection[item]),
    };
    try {
      await (props.mode === 'pickup'
        ? props.onSubmit({ ...handover, documentsVerified: true })
        : props.onSubmit(handover));
      form.reset({ ...values, conditionNotes: '' });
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

      {props.mode === 'return' && (
        <ReturnDifference
          odometerKm={odometerKm}
          fuelPercent={fuelPercent}
          pickupOdometerKm={props.pickupOdometerKm}
          pickupFuelPercent={props.pickupFuelPercent}
        />
      )}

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
          maxLength={2000}
          rows={4}
          placeholder={tr('Scratches, dents, missing equipment…')}
          {...form.register('conditionNotes')}
        />
        <span className="field-error">
          {tr(form.formState.errors.conditionNotes?.message ?? '')}
        </span>
      </label>

      {props.mode === 'pickup' && (
        <fieldset className="handover-documents">
          <legend>{tr('Document verification')}</legend>
          <label className="handover-checklist-item">
            <input type="checkbox" {...form.register('documentsVerified')} />
            <span>{tr('I checked the physical driving licence and identity document')}</span>
          </label>
          <span className="field-error">
            {tr(form.formState.errors.documentsVerified?.message ?? '')}
          </span>
        </fieldset>
      )}

      {isBlocked && blockedMessage !== undefined && (
        <wa-callout variant="warning" size="s">
          <wa-icon slot="icon" name="triangle-exclamation"></wa-icon>
          {blockedMessage}
        </wa-callout>
      )}

      {errorMessage !== null && (
        <wa-callout variant="danger" role="alert">
          <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
          {errorMessage}
        </wa-callout>
      )}
      <button
        className="wa-brand wa-accent wa-align-self-start"
        type="submit"
        disabled={
          isBlocked ||
          form.formState.isSubmitting ||
          (props.mode === 'pickup' && !documentsVerified)
        }
      >
        <wa-icon name="key"></wa-icon>
        <span>{form.formState.isSubmitting ? tr('Saving…') : submitLabel}</span>
      </button>
    </form>
  );
}

interface ReturnDifferenceProps {
  readonly odometerKm: string;
  readonly fuelPercent: string;
  readonly pickupOdometerKm: number;
  readonly pickupFuelPercent: number | null;
}

/** Live comparison with the pick-up record so staff spot a mistyped reading at once. */
function ReturnDifference({
  odometerKm,
  fuelPercent,
  pickupOdometerKm,
  pickupFuelPercent,
}: ReturnDifferenceProps) {
  const tr = useT();
  const odometer = Number(odometerKm);
  const drivenKm = Number.isInteger(odometer) ? odometer - pickupOdometerKm : null;
  const fuel = Number(fuelPercent);
  const fuelDifference =
    fuelPercent !== '' && Number.isInteger(fuel) && pickupFuelPercent !== null
      ? fuel - pickupFuelPercent
      : null;

  return (
    <dl className="spec-grid">
      <div>
        <dt className="muted">{tr('Driven')}</dt>
        <dd>{drivenKm === null || drivenKm < 0 ? EMPTY_VALUE : `${drivenKm} km`}</dd>
      </div>
      <div>
        <dt className="muted">{tr('Fuel compared to pick-up')}</dt>
        <dd>
          {fuelDifference === null
            ? pickupFuelPercent === null
              ? tr('Not recorded at pick-up')
              : EMPTY_VALUE
            : `${fuelDifference > 0 ? '+' : ''}${fuelDifference} %`}
        </dd>
      </div>
    </dl>
  );
}
