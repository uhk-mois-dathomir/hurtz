import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { queryKeys } from '../../../shared/api/query-keys';
import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import { useT } from '../../../shared/i18n/translate';
import { updateCustomerProfile, type CustomerProfile } from '../../customers/api/customers.api';

const LICENSE_CATEGORIES = [
  'AM',
  'A1',
  'A2',
  'A',
  'B1',
  'B',
  'BE',
  'C1',
  'C1E',
  'C',
  'CE',
  'D1',
  'D1E',
  'D',
  'DE',
  'T',
] as const;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const profileSchema = z.object({
  phone: z
    .string()
    .refine(
      (value) => value === '' || /^\+?[0-9][0-9 ()-]{5,30}[0-9]$/.test(value),
      'Invalid phone',
    ),
  dateOfBirth: z
    .string()
    .refine((value) => value === '' || DATE_PATTERN.test(value), 'Use YYYY-MM-DD'),
  driverLicenseNumber: z
    .string()
    .refine(
      (value) => value === '' || /^[A-Za-z0-9][A-Za-z0-9 -]{3,38}[A-Za-z0-9]$/.test(value),
      'Invalid licence number',
    ),
  driverLicenseValidUntil: z
    .string()
    .refine((value) => value === '' || DATE_PATTERN.test(value), 'Use YYYY-MM-DD'),
  driverLicenseCategories: z.array(z.enum(LICENSE_CATEGORIES)),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

const SERVER_FIELDS = [
  'phone',
  'dateOfBirth',
  'driverLicenseNumber',
  'driverLicenseValidUntil',
  'driverLicenseCategories',
] as const satisfies readonly (keyof ProfileFormValues)[];

interface AdminCustomerProfileFormProps {
  readonly userId: string;
  readonly profile: CustomerProfile;
  readonly onSaved?: () => void | Promise<void>;
  readonly onCancel?: () => void;
}

/** Administrator editor for a customer's contact and driving-licence details. */
export function AdminCustomerProfileForm({
  userId,
  profile,
  onSaved,
  onCancel,
}: AdminCustomerProfileFormProps) {
  const tr = useT();
  const queryClient = useQueryClient();
  const [submissionError, setSubmissionError] = useState<unknown>(null);
  const errorMessage = summarizeServerError(
    submissionError,
    splitServerFieldErrors(submissionError, SERVER_FIELDS),
  );

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    values: {
      phone: profile.phone ?? '',
      dateOfBirth: profile.dateOfBirth ?? '',
      driverLicenseNumber: profile.driverLicenseNumber ?? '',
      driverLicenseValidUntil: profile.driverLicenseValidUntil ?? '',
      driverLicenseCategories: profile.driverLicenseCategories.filter(
        (category): category is (typeof LICENSE_CATEGORIES)[number] =>
          LICENSE_CATEGORIES.some((known) => known === category),
      ),
    },
  });

  const saveMutation = useMutation({
    mutationFn: (values: ProfileFormValues) =>
      updateCustomerProfile(userId, {
        phone: values.phone.trim() === '' ? null : values.phone.trim(),
        dateOfBirth: values.dateOfBirth === '' ? null : values.dateOfBirth,
        driverLicenseNumber:
          values.driverLicenseNumber.trim() === '' ? null : values.driverLicenseNumber.trim(),
        driverLicenseValidUntil:
          values.driverLicenseValidUntil === '' ? null : values.driverLicenseValidUntil,
        driverLicenseCategories: values.driverLicenseCategories,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [queryKeys.customerProfile] }),
        queryClient.invalidateQueries({ queryKey: [queryKeys.adminCustomers] }),
        queryClient.invalidateQueries({ queryKey: [queryKeys.adminReservation] }),
      ]);
      await onSaved?.();
    },
  });

  const submit = form.handleSubmit(async (values) => {
    setSubmissionError(null);
    try {
      await saveMutation.mutateAsync(values);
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
      <div className="form-grid">
        <label>
          {tr('Phone')}
          <input
            type="tel"
            maxLength={32}
            placeholder="+420 777 123 456"
            {...form.register('phone')}
          />
          <span className="field-error">{tr(form.formState.errors.phone?.message ?? '')}</span>
        </label>
        <label>
          {tr('Date of birth')}
          <input type="date" {...form.register('dateOfBirth')} />
          <span className="field-error">
            {tr(form.formState.errors.dateOfBirth?.message ?? '')}
          </span>
        </label>
        <label>
          {tr('Licence number')}
          <input maxLength={40} placeholder="EA123456" {...form.register('driverLicenseNumber')} />
          <span className="field-error">
            {tr(form.formState.errors.driverLicenseNumber?.message ?? '')}
          </span>
        </label>
        <label>
          {tr('Licence valid until')}
          <input type="date" {...form.register('driverLicenseValidUntil')} />
          <span className="field-error">
            {tr(form.formState.errors.driverLicenseValidUntil?.message ?? '')}
          </span>
        </label>
      </div>

      <fieldset className="checkbox-grid">
        <legend>{tr('Licence categories')}</legend>
        {LICENSE_CATEGORIES.map((category) => (
          <label key={category}>
            <input type="checkbox" value={category} {...form.register('driverLicenseCategories')} />
            <span>{category}</span>
          </label>
        ))}
      </fieldset>

      {errorMessage !== null && (
        <wa-callout variant="danger" role="alert">
          <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
          {errorMessage}
        </wa-callout>
      )}

      <div className="wa-cluster wa-gap-s">
        <button
          className="wa-brand wa-accent"
          type="submit"
          disabled={form.formState.isSubmitting || saveMutation.isPending}
        >
          <wa-icon name="floppy-disk"></wa-icon>
          <span>{saveMutation.isPending ? tr('Saving…') : tr('Save driver details')}</span>
        </button>
        {onCancel !== undefined && (
          <button className="wa-neutral wa-outlined" type="button" onClick={onCancel}>
            {tr('Cancel')}
          </button>
        )}
      </div>
    </form>
  );
}
