import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import type { Branch } from '../../../shared/api/types';

export const WEEKDAYS = [
  [1, 'Mon'],
  [2, 'Tue'],
  [3, 'Wed'],
  [4, 'Thu'],
  [5, 'Fri'],
  [6, 'Sat'],
  [7, 'Sun'],
] as const;

const OPENS_AT_PATTERN = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
const CLOSES_AT_PATTERN = /^(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/;
const MAX_OPENING_PERIODS = 42;

const openingPeriodSchema = z
  .object({
    dayOfWeek: z.string(),
    opensAt: z.string().regex(OPENS_AT_PATTERN, 'Use HH:MM'),
    closesAt: z.string().regex(CLOSES_AT_PATTERN, 'Use HH:MM or 24:00'),
  })
  .refine((period) => period.opensAt < period.closesAt, {
    path: ['closesAt'],
    message: 'Closing time must be after opening time',
  });

const branchSchema = z
  .object({
    allowAfterHoursReturn: z.boolean(),
    afterHoursReturnInstructions: z.string().trim().max(1000),
    name: z.string().trim().min(1, 'Name is required').max(120),
    address: z.string().trim().max(240),
    timeZone: z.string().trim().min(1, 'Time zone is required'),
    latitude: z
      .string()
      .refine(
        (value) =>
          value === '' || (Number.isFinite(Number(value)) && Math.abs(Number(value)) <= 90),
        'Invalid latitude',
      ),
    longitude: z
      .string()
      .refine(
        (value) =>
          value === '' || (Number.isFinite(Number(value)) && Math.abs(Number(value)) <= 180),
        'Invalid longitude',
      ),
    /** Unrestricted means the branch is never closed; the backend models that as null. */
    isUnrestricted: z.boolean(),
    openingHours: z.array(openingPeriodSchema).max(MAX_OPENING_PERIODS),
  })
  .refine(
    (value) => !value.allowAfterHoursReturn || value.afterHoursReturnInstructions.length > 0,
    { path: ['afterHoursReturnInstructions'], message: 'Return instructions are required' },
  );

export type BranchFormValues = z.infer<typeof branchSchema>;

/** The shape both create and update accept; `isActive` is toggled from the table. */
export interface BranchFormOutput {
  readonly afterHoursReturnInstructions: string | null;
  readonly name: string;
  readonly address?: string;
  readonly timeZone: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly openingHours: { dayOfWeek: number; opensAt: string; closesAt: string }[] | null;
}

const SERVER_FIELDS = [
  'afterHoursReturnInstructions',
  'name',
  'address',
  'timeZone',
  'latitude',
  'longitude',
  'openingHours',
] as const satisfies readonly (keyof BranchFormValues)[];

const EMPTY_BRANCH: BranchFormValues = {
  allowAfterHoursReturn: true,
  afterHoursReturnInstructions:
    'Vozidlo zaparkujte na označeném místě pro vrácení u pobočky, uzamkněte jej a klíče vložte do označené schránky. Poté v detailu rezervace nahlaste odevzdání. Pokud místo nebo schránku nenajdete, kontaktujte pobočku; klíče nenechávejte volně u vozidla.',
  name: '',
  address: '',
  timeZone: 'Europe/Prague',
  latitude: '',
  longitude: '',
  isUnrestricted: true,
  openingHours: [],
};

function toFormValues(branch: Branch): BranchFormValues {
  return {
    allowAfterHoursReturn: branch.afterHoursReturnInstructions !== null,
    afterHoursReturnInstructions: branch.afterHoursReturnInstructions ?? '',
    name: branch.name,
    address: branch.address ?? '',
    timeZone: branch.timeZone,
    latitude: branch.latitude === null ? '' : String(branch.latitude),
    longitude: branch.longitude === null ? '' : String(branch.longitude),
    isUnrestricted: branch.openingHours === null,
    openingHours: (branch.openingHours ?? []).map((period) => ({
      dayOfWeek: String(period.dayOfWeek),
      opensAt: period.opensAt,
      closesAt: period.closesAt,
    })),
  };
}

function toOutput(values: BranchFormValues): BranchFormOutput {
  return {
    afterHoursReturnInstructions: values.allowAfterHoursReturn
      ? values.afterHoursReturnInstructions.trim()
      : null,
    name: values.name.trim(),
    address: values.address.trim() === '' ? undefined : values.address.trim(),
    timeZone: values.timeZone.trim(),
    latitude: values.latitude === '' ? undefined : Number(values.latitude),
    longitude: values.longitude === '' ? undefined : Number(values.longitude),
    openingHours: values.isUnrestricted
      ? null
      : values.openingHours.map((period) => ({
          dayOfWeek: Number(period.dayOfWeek),
          opensAt: period.opensAt,
          closesAt: period.closesAt,
        })),
  };
}

interface BranchFormProps {
  readonly title: string;
  readonly submitLabel: string;
  /** Omitted when creating a new branch. */
  readonly branch?: Branch;
  readonly onSubmit: (input: BranchFormOutput) => Promise<unknown>;
}

export function BranchForm({ title, submitLabel, branch, onSubmit }: BranchFormProps) {
  const tr = useT();
  const [submissionError, setSubmissionError] = useState<unknown>(null);
  const errorMessage = summarizeServerError(
    submissionError,
    splitServerFieldErrors(submissionError, SERVER_FIELDS),
  );
  const [isSaved, setIsSaved] = useState(false);

  const form = useForm<BranchFormValues>({
    resolver: zodResolver(branchSchema),
    // Re-syncs when another branch is selected in the table.
    values: branch === undefined ? EMPTY_BRANCH : toFormValues(branch),
  });
  const periods = useFieldArray({ control: form.control, name: 'openingHours' });
  const isUnrestricted = form.watch('isUnrestricted');

  const submit = form.handleSubmit(async (values) => {
    setSubmissionError(null);
    setIsSaved(false);
    try {
      await onSubmit(toOutput(values));
      setIsSaved(true);
      if (branch === undefined) form.reset(EMPTY_BRANCH);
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
        <h2>{title}</h2>
        <div className="form-grid">
          <label>
            {tr('Name')}
            <input maxLength={120} {...form.register('name')} />
            <span className="field-error">{tr(form.formState.errors.name?.message ?? '')}</span>
          </label>
          <label>
            {tr('Address')}
            <input maxLength={240} placeholder={tr('optional')} {...form.register('address')} />
            <span className="field-error">{tr(form.formState.errors.address?.message ?? '')}</span>
          </label>
          <label>
            {tr('Time zone')}
            <input placeholder="Europe/Prague" {...form.register('timeZone')} />
            <span className="field-error">{tr(form.formState.errors.timeZone?.message ?? '')}</span>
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

        <fieldset className="wa-stack wa-gap-m">
          <legend>{tr('Opening hours')}</legend>
          <label>
            <input type="checkbox" {...form.register('isUnrestricted')} />
            {tr('Open around the clock (no restriction)')}
          </label>
          {!isUnrestricted && (
            <>
              {periods.fields.length === 0 && (
                <p className="muted">
                  {tr(
                    'No opening period defined. Pick-up is unavailable; enabled key drops remain available.',
                  )}
                </p>
              )}
              {periods.fields.map((field, index) => (
                <div className="form-grid" key={field.id}>
                  <label>
                    {tr('Day')}
                    <select {...form.register(`openingHours.${index}.dayOfWeek`)}>
                      {WEEKDAYS.map(([value, label]) => (
                        <option key={value} value={String(value)}>
                          {tr(label)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {tr('Opens')}{' '}
                    <input
                      placeholder="08:00"
                      {...form.register(`openingHours.${index}.opensAt`)}
                    />
                    <span className="field-error">
                      {tr(form.formState.errors.openingHours?.[index]?.opensAt?.message ?? '')}
                    </span>
                  </label>
                  <label>
                    {tr('Closes')}
                    <input
                      placeholder="18:00"
                      {...form.register(`openingHours.${index}.closesAt`)}
                    />
                    <span className="field-error">
                      {tr(form.formState.errors.openingHours?.[index]?.closesAt?.message ?? '')}
                    </span>
                  </label>
                  <button
                    className="wa-neutral wa-outlined"
                    type="button"
                    onClick={() => periods.remove(index)}
                  >
                    {tr('Remove period')}
                  </button>
                </div>
              ))}
              <button
                className="wa-neutral wa-outlined"
                type="button"
                disabled={periods.fields.length >= MAX_OPENING_PERIODS}
                onClick={() =>
                  periods.append({ dayOfWeek: '1', opensAt: '08:00', closesAt: '18:00' })
                }
              >
                {tr('Add period')}
              </button>
            </>
          )}
        </fieldset>

        <fieldset className="wa-stack wa-gap-m">
          <legend>{tr('After-hours return')}</legend>
          <label>
            <input type="checkbox" {...form.register('allowAfterHoursReturn')} />
            {tr('Allow after-hours key drop')}
          </label>
          <p className="muted">
            {tr(
              'Pick-up still requires the branch to be open. Staff must inspect the vehicle before completing the rental.',
            )}
          </p>
          {form.watch('allowAfterHoursReturn') && (
            <label>
              {tr('Return instructions')}
              <textarea
                rows={4}
                maxLength={1000}
                {...form.register('afterHoursReturnInstructions')}
              />
              <span className="field-error">
                {tr(form.formState.errors.afterHoursReturnInstructions?.message ?? '')}
              </span>
            </label>
          )}
        </fieldset>
        {errorMessage !== null && (
          <wa-callout variant="danger" role="alert">
            <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
            {errorMessage}
          </wa-callout>
        )}
        {isSaved && (
          <wa-callout variant="success">
            <wa-icon slot="icon" name="circle-check"></wa-icon>
            {tr('Branch saved.')}
          </wa-callout>
        )}
        <button className="wa-brand wa-accent" type="submit" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? tr('Saving…') : submitLabel}
        </button>
      </form>
    </wa-card>
  );
}
