import { queryKeys } from '../../../shared/api/query-keys';
import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { QueryPanel } from '../../../shared/components/QueryPanel';
import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import { getMyProfile, updateMyProfile } from '../api/customers.api';
import { PageHeader } from '../../../shared/components/PageHeader';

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
/** Only an interrupted booking may send the customer back; anything else is ignored. */
const BOOKING_RETURN_PREFIX = '/reserve/';

const profileSchema = z.object({
  phone: z
    .string()
    .refine(
      (value) => value === '' || /^\+?[0-9][0-9 ()-]{5,30}[0-9]$/.test(value),
      'Invalid phone',
    )
    .optional(),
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

type ProfileForm = z.infer<typeof profileSchema>;

const SERVER_FIELDS = [
  'phone',
  'dateOfBirth',
  'driverLicenseNumber',
  'driverLicenseValidUntil',
  'driverLicenseCategories',
] as const satisfies readonly (keyof ProfileForm)[];

export function ProfilePage() {
  const tr = useT();
  const queryClient = useQueryClient();
  const [submissionError, setSubmissionError] = useState<unknown>(null);
  const errorMessage = summarizeServerError(
    submissionError,
    splitServerFieldErrors(submissionError, SERVER_FIELDS),
  );
  const [isSaved, setIsSaved] = useState(false);
  const profileQuery = useQuery({ queryKey: [queryKeys.customerProfile], queryFn: getMyProfile });
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get('redirect');
  const bookingReturn = redirect?.startsWith(BOOKING_RETURN_PREFIX) === true ? redirect : null;

  const form = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
    // The query result arrives before the form is shown, so values come from it
    // directly instead of being synchronised by an effect.
    values:
      profileQuery.data === undefined
        ? undefined
        : {
            phone: profileQuery.data.phone ?? '',
            dateOfBirth: profileQuery.data.dateOfBirth ?? '',
            driverLicenseNumber: profileQuery.data.driverLicenseNumber ?? '',
            driverLicenseValidUntil: profileQuery.data.driverLicenseValidUntil ?? '',
            driverLicenseCategories: profileQuery.data.driverLicenseCategories.filter(
              (category): category is (typeof LICENSE_CATEGORIES)[number] =>
                LICENSE_CATEGORIES.some((known) => known === category),
            ),
          },
    defaultValues: {
      phone: '',
      dateOfBirth: '',
      driverLicenseNumber: '',
      driverLicenseValidUntil: '',
      driverLicenseCategories: [],
    },
  });

  const saveMutation = useMutation({
    mutationFn: (values: ProfileForm) =>
      updateMyProfile({
        phone: values.phone === '' ? null : values.phone,
        dateOfBirth: values.dateOfBirth === '' ? null : values.dateOfBirth,
        driverLicenseNumber: values.driverLicenseNumber === '' ? null : values.driverLicenseNumber,
        driverLicenseValidUntil:
          values.driverLicenseValidUntil === '' ? null : values.driverLicenseValidUntil,
        driverLicenseCategories: values.driverLicenseCategories,
      }),
    onSuccess: async () => {
      // Also refreshes the booking's driver check, which is keyed under the profile.
      await queryClient.invalidateQueries({ queryKey: [queryKeys.customerProfile] });
    },
  });

  const submit = form.handleSubmit(async (values) => {
    setSubmissionError(null);
    setIsSaved(false);
    try {
      await saveMutation.mutateAsync(values);
      setIsSaved(true);
    } catch (error: unknown) {
      const assigned = splitServerFieldErrors(error, SERVER_FIELDS, 'en');
      for (const field of assigned.fields) {
        form.setError(field.name, { type: 'server', message: field.message });
      }
      setSubmissionError(error);
    }
  });

  const profile = profileQuery.data;
  // Eligibility is decided by the server at hand-over; this only tells the
  // customer whether anything is still missing from the profile.
  const hasLicenceDetails =
    profile !== undefined &&
    profile.driverLicenseNumber !== null &&
    profile.driverLicenseValidUntil !== null &&
    profile.driverLicenseCategories.length > 0;

  return (
    <div className="wa-stack wa-gap-xl">
      <PageHeader
        title={tr('Driver profile')}
        description={tr(
          'A current category B licence is required before a car can be handed over. Show your licence at the branch when you collect the car.',
        )}
      />

      {bookingReturn !== null && (
        <wa-callout variant="brand">
          <wa-icon slot="icon" name="car-side"></wa-icon>
          <div className="wa-stack wa-gap-s wa-align-items-start">
            <span>
              {tr(
                'Your booking is waiting. Save the missing details, then continue with the same car and dates.',
              )}
            </span>
            <Link className="wa-button wa-brand wa-accent" to={bookingReturn}>
              <wa-icon name="arrow-right"></wa-icon>
              <span>{tr('Continue booking')}</span>
            </Link>
          </div>
        </wa-callout>
      )}

      <QueryPanel
        isPending={profileQuery.isPending}
        error={profileQuery.error}
        loadingLabel={tr('Loading profile…')}
      >
        {profile !== undefined && (
          <>
            <wa-callout variant={hasLicenceDetails ? 'success' : 'warning'}>
              <wa-icon slot="icon" name={hasLicenceDetails ? 'circle-check' : 'id-card'}></wa-icon>
              {tr(
                hasLicenceDetails
                  ? 'Your licence details are complete. Show the licence when you collect the car; the branch checks it at hand-over.'
                  : 'Some licence details are still missing. Fill them in below, then show your licence when you collect the car.',
              )}
            </wa-callout>

            <wa-card>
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
                    <input placeholder="+420 123 456 789" {...form.register('phone')} />
                    <span className="field-error">
                      {tr(form.formState.errors.phone?.message ?? '')}
                    </span>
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
                    <input {...form.register('driverLicenseNumber')} />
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
                      <input
                        type="checkbox"
                        value={category}
                        {...form.register('driverLicenseCategories')}
                      />{' '}
                      {category}
                    </label>
                  ))}
                </fieldset>
                <span className="field-error">
                  {tr(form.formState.errors.driverLicenseCategories?.message ?? '')}
                </span>

                {errorMessage !== null && (
                  <wa-callout variant="danger" role="alert">
                    <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
                    {errorMessage}
                  </wa-callout>
                )}
                {isSaved && (
                  <wa-callout variant="success">
                    <wa-icon slot="icon" name="circle-check"></wa-icon>
                    {tr('Profile saved.')}
                  </wa-callout>
                )}

                <button
                  className="wa-brand wa-accent"
                  type="submit"
                  disabled={saveMutation.isPending}
                >
                  <wa-icon name="floppy-disk"></wa-icon>
                  <span>{tr(saveMutation.isPending ? 'Saving…' : 'Save profile')}</span>
                </button>
              </form>
            </wa-card>
          </>
        )}
      </QueryPanel>
    </div>
  );
}
