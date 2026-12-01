import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ApiError } from '../../../shared/api/http';
import { queryKeys } from '../../../shared/api/query-keys';
import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import { useT } from '../../../shared/i18n/translate';
import { createAdminCustomer, type AdminCustomerDetail } from '../api/admin.api';

const createCustomerSchema = z.object({
  fullName: z.string().trim().min(2, 'Name must have at least 2 characters').max(120),
  email: z.string().trim().email('Invalid email').max(254),
  phone: z
    .string()
    .trim()
    .min(1, 'Phone is required')
    .max(32)
    .regex(/^\+?[0-9][0-9 ()-]{5,30}[0-9]$/, 'Invalid phone'),
});

type CreateCustomerFormValues = z.infer<typeof createCustomerSchema>;

const SERVER_FIELDS = [
  'fullName',
  'email',
  'phone',
] as const satisfies readonly (keyof CreateCustomerFormValues)[];

interface AdminCreateCustomerFormProps {
  readonly onCreated: (customer: AdminCustomerDetail) => void;
  readonly onSelectExisting?: (userId: string) => void;
  readonly onCancel?: () => void;
}

/**
 * Registers a walk-in or phone customer without an online login.
 * If a customer with the same e-mail already exists, offers selecting them instead of duplicating.
 */
export function AdminCreateCustomerForm({
  onCreated,
  onSelectExisting,
  onCancel,
}: AdminCreateCustomerFormProps) {
  const tr = useT();
  const queryClient = useQueryClient();
  const [submissionError, setSubmissionError] = useState<unknown>(null);
  const [existingUserId, setExistingUserId] = useState<string | null>(null);

  const errorMessage = summarizeServerError(
    submissionError,
    splitServerFieldErrors(submissionError, SERVER_FIELDS),
  );

  const form = useForm<CreateCustomerFormValues>({
    resolver: zodResolver(createCustomerSchema),
    defaultValues: { fullName: '', email: '', phone: '' },
  });

  const createMutation = useMutation({
    mutationFn: createAdminCustomer,
    onSuccess: async (customer) => {
      await queryClient.invalidateQueries({ queryKey: [queryKeys.adminCustomers] });
      form.reset();
      setExistingUserId(null);
      onCreated(customer);
    },
  });

  const submit = form.handleSubmit(async (values) => {
    setSubmissionError(null);
    setExistingUserId(null);
    try {
      await createMutation.mutateAsync(values);
    } catch (error: unknown) {
      if (
        error instanceof ApiError &&
        error.problem?.code === 'CUSTOMER_EMAIL_EXISTS' &&
        typeof error.problem.params?.existingUserId === 'string'
      ) {
        setExistingUserId(error.problem.params.existingUserId);
      }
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
      <p className="muted">
        {tr(
          'Creates a branch customer record without an online login. Driver licence details can be added now or before pick-up.',
        )}
      </p>
      <div className="form-grid">
        <label>
          {tr('Full name')}
          <input
            autoComplete="off"
            maxLength={120}
            placeholder={tr('e.g. Jan Novak')}
            {...form.register('fullName')}
          />
          <span className="field-error">{tr(form.formState.errors.fullName?.message ?? '')}</span>
        </label>
        <label>
          {tr('E-mail')}
          <input
            type="email"
            autoComplete="off"
            maxLength={254}
            placeholder="jan.novak@example.com"
            {...form.register('email')}
          />
          <span className="field-error">{tr(form.formState.errors.email?.message ?? '')}</span>
        </label>
        <label>
          {tr('Phone')}
          <input
            type="tel"
            autoComplete="off"
            maxLength={32}
            placeholder="+420 777 123 456"
            {...form.register('phone')}
          />
          <span className="field-error">{tr(form.formState.errors.phone?.message ?? '')}</span>
        </label>
      </div>

      {errorMessage !== null && (
        <wa-callout variant="danger" role="alert">
          <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
          <div className="wa-stack wa-gap-xs">
            <span>{errorMessage}</span>
            {existingUserId !== null && onSelectExisting !== undefined && (
              <button
                type="button"
                className="wa-neutral wa-outlined wa-size-s wa-align-self-start"
                onClick={() => onSelectExisting(existingUserId)}
              >
                <wa-icon name="user-check"></wa-icon>
                <span>{tr('Select existing customer')}</span>
              </button>
            )}
          </div>
        </wa-callout>
      )}

      <div className="wa-cluster wa-gap-s">
        <button
          className="wa-brand wa-accent"
          type="submit"
          disabled={form.formState.isSubmitting || createMutation.isPending}
        >
          <wa-icon name="user-plus"></wa-icon>
          <span>{createMutation.isPending ? tr('Creating customer…') : tr('Create customer')}</span>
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
