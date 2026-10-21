import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { QueryPanel } from '../../../shared/components/QueryPanel';
import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import { formatDateTime } from '../../../shared/utils/date';
import { getMyProfile, updateMyProfile } from '../api/customers.api';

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
  const queryClient = useQueryClient();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const profileQuery = useQuery({ queryKey: ['customer-profile'], queryFn: getMyProfile });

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
      await queryClient.invalidateQueries({ queryKey: ['customer-profile'] });
    },
  });

  const submit = form.handleSubmit(async (values) => {
    setErrorMessage(null);
    setIsSaved(false);
    try {
      await saveMutation.mutateAsync(values);
      setIsSaved(true);
    } catch (error: unknown) {
      const assigned = splitServerFieldErrors(error, SERVER_FIELDS);
      for (const field of assigned.fields) {
        form.setError(field.name, { type: 'server', message: field.message });
      }
      setErrorMessage(summarizeServerError(error, assigned));
    }
  });

  const profile = profileQuery.data;
  // An absent profile is not a verified one, so the check must not read `undefined`
  // as "not null".
  const isVerified = profile !== undefined && profile.driverLicenseVerifiedAt !== null;
  const hasLicenceDetails =
    profile !== undefined &&
    profile.driverLicenseNumber !== null &&
    profile.driverLicenseValidUntil !== null &&
    profile.driverLicenseCategories.length > 0;

  return (
    <div className="stack-lg">
      <section>
        <p className="eyebrow">Customer area</p>
        <h1>Driver profile</h1>
        <p className="muted">
          A current, verified category B licence is required before a car can be handed over. An
          administrator confirms the licence at the branch.
        </p>
      </section>

      <QueryPanel
        isPending={profileQuery.isPending}
        error={profileQuery.error}
        loadingLabel="Loading profile…"
      >
        {profile !== undefined && (
          <>
            <section className={isVerified ? 'success-card stack-md' : 'panel stack-md'}>
              <p className="eyebrow">Licence status</p>
              {isVerified ? (
                <p>
                  Verified on {formatDateTime(profile.driverLicenseVerifiedAt ?? '')}. You are ready
                  to pick up a car.
                </p>
              ) : hasLicenceDetails ? (
                <p>
                  Your licence details are filled in but not verified yet. Bring the licence to the
                  branch; an administrator confirms it when you collect the car.
                </p>
              ) : (
                <p>
                  Not verified yet. Fill in your licence details here, then show the licence when
                  you collect the car.
                </p>
              )}
            </section>

            <form
              className="form-card stack-md"
              onSubmit={(event) => {
                void submit(event);
              }}
            >
              <div className="form-grid">
                <label>
                  Phone
                  <input placeholder="+420 123 456 789" {...form.register('phone')} />
                  <span className="field-error">{form.formState.errors.phone?.message}</span>
                </label>
                <label>
                  Date of birth
                  <input type="date" {...form.register('dateOfBirth')} />
                  <span className="field-error">{form.formState.errors.dateOfBirth?.message}</span>
                </label>
                <label>
                  Licence number
                  <input {...form.register('driverLicenseNumber')} />
                  <span className="field-error">
                    {form.formState.errors.driverLicenseNumber?.message}
                  </span>
                </label>
                <label>
                  Licence valid until
                  <input type="date" {...form.register('driverLicenseValidUntil')} />
                  <span className="field-error">
                    {form.formState.errors.driverLicenseValidUntil?.message}
                  </span>
                </label>
              </div>

              <fieldset className="checkbox-grid">
                <legend className="eyebrow">Licence categories</legend>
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
                {form.formState.errors.driverLicenseCategories?.message}
              </span>

              {errorMessage !== null && <div className="error-panel">{errorMessage}</div>}
              {isSaved && <div className="success-inline">Profile saved.</div>}

              <button
                className="button button-primary"
                type="submit"
                disabled={saveMutation.isPending}
              >
                {saveMutation.isPending ? 'Saving…' : 'Save profile'}
              </button>
            </form>
          </>
        )}
      </QueryPanel>
    </div>
  );
}
