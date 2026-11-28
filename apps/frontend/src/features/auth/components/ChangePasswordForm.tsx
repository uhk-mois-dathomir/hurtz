import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import { changePassword } from '../api/auth.api';

const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 128;

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
    newPassword: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
    confirmPassword: z.string(),
  })
  .superRefine((value, context) => {
    if (value.newPassword !== value.confirmPassword) {
      context.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'The two passwords differ',
      });
    }
    if (value.newPassword === value.currentPassword) {
      context.addIssue({
        code: 'custom',
        path: ['newPassword'],
        message: 'Choose a password you have not used here',
      });
    }
  });

type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

const SERVER_FIELDS = ['currentPassword', 'newPassword'] as const;

interface ChangePasswordFormProps {
  /** Called once the server has accepted the change and dropped every session. */
  readonly onChanged: () => void;
}

export function ChangePasswordForm({ onChanged }: ChangePasswordFormProps) {
  const tr = useT();
  const [submissionError, setSubmissionError] = useState<unknown>(null);
  const errorMessage = summarizeServerError(
    submissionError,
    splitServerFieldErrors(submissionError, SERVER_FIELDS),
  );
  const form = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const submit = form.handleSubmit(async (values) => {
    setSubmissionError(null);
    try {
      await changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      form.reset();
      onChanged();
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
        <h2>{tr('Change password')}</h2>
        <wa-callout variant="warning" size="s">
          <wa-icon slot="icon" name="triangle-exclamation"></wa-icon>
          {tr('Changing the password signs you out of every device, including this one.')}
        </wa-callout>
        <label>
          {tr('Current password')}{' '}
          <input
            type="password"
            autoComplete="current-password"
            {...form.register('currentPassword')}
          />
          <span className="field-error">
            {tr(form.formState.errors.currentPassword?.message ?? '')}
          </span>
        </label>
        <label>
          {tr('New password')}
          <input type="password" autoComplete="new-password" {...form.register('newPassword')} />
          <span className="field-error">
            {tr(form.formState.errors.newPassword?.message ?? '')}
          </span>
        </label>
        <label>
          {tr('Repeat new password')}
          <input
            type="password"
            autoComplete="new-password"
            {...form.register('confirmPassword')}
          />
          <span className="field-error">
            {tr(form.formState.errors.confirmPassword?.message ?? '')}
          </span>
        </label>
        {errorMessage !== null && (
          <wa-callout variant="danger" role="alert">
            <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
            {errorMessage}
          </wa-callout>
        )}
        <button className="wa-brand wa-accent" type="submit" disabled={form.formState.isSubmitting}>
          {tr(form.formState.isSubmitting ? 'Saving…' : 'Change password')}
        </button>
      </form>
    </wa-card>
  );
}
