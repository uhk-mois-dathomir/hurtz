import { useId, useState } from 'react';
import { ConfirmDialog } from '../../../shared/components/ConfirmDialog';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { queryKeys } from '../../../shared/api/query-keys';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { moneyInput } from '../../../shared/schemas/money-input';
import { formatMoney } from '../../../shared/utils/money';
import { getRefundablePayment, refundPayment, type Payment } from '../../payments';

interface RefundPaymentFormProps {
  readonly payment: Payment;
  readonly onRefunded: () => Promise<void>;
}

export function RefundPaymentForm({ payment, onRefunded }: RefundPaymentFormProps) {
  const tr = useT();
  const fieldId = useId();
  const [pendingAmount, setPendingAmount] = useState<number>();
  const paymentsQuery = useQuery({
    queryKey: [queryKeys.paymentRefundable, payment.id],
    queryFn: () => getRefundablePayment(payment.id),
  });
  const remainingCents = Math.round((paymentsQuery.data?.remainingAmount ?? 0) * 100);
  const schema = z.object({
    amount: moneyInput(0.01, 'Enter a positive refund amount').refine(
      (value) => Math.round(Number(value) * 100) <= remainingCents,
      'Refund exceeds the remaining amount',
    ),
  });
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { amount: '' },
  });
  const mutation = useMutation({
    mutationFn: (amount: number) => refundPayment(payment.id, { amount }),
    onSuccess: async () => {
      setPendingAmount(undefined);
      form.reset();
      await onRefunded();
    },
    onError: async () => {
      setPendingAmount(undefined);
      await paymentsQuery.refetch();
    },
  });
  const isDisabled = mutation.isPending || paymentsQuery.isFetching || paymentsQuery.isError;
  return (
    <QueryPanel
      isPending={paymentsQuery.isPending}
      error={paymentsQuery.error}
      loadingLabel={tr('Loading payments…')}
    >
      {remainingCents === 0 ? (
        <span className="muted">{tr('Fully refunded')}</span>
      ) : (
        <form
          noValidate
          className="wa-stack wa-gap-m"
          onSubmit={(event) => {
            void form.handleSubmit((values) => {
              mutation.reset();
              setPendingAmount(Number(values.amount));
            })(event);
          }}
        >
          <span className="muted">
            {tr('Refundable')}: {formatMoney(remainingCents / 100, payment.currency)}
          </span>
          <label>
            <span id={`${fieldId}-label`}>{tr('Refund amount')}</span>
            <input
              inputMode="decimal"
              aria-labelledby={`${fieldId}-label`}
              aria-describedby={form.formState.errors.amount ? `${fieldId}-error` : undefined}
              aria-invalid={Boolean(form.formState.errors.amount)}
              {...form.register('amount')}
            />
            <span id={`${fieldId}-error`} className="field-error" role="alert">
              {tr(form.formState.errors.amount?.message ?? '')}
            </span>
          </label>
          <button className="wa-neutral wa-outlined" type="submit" disabled={isDisabled}>
            {tr('Review refund')}
          </button>
          <button
            className="wa-neutral wa-outlined"
            type="button"
            disabled={isDisabled}
            onClick={() => {
              mutation.reset();
              setPendingAmount(remainingCents / 100);
            }}
          >
            {tr(
              remainingCents === Math.round(payment.amount * 100)
                ? 'Refund in full'
                : 'Refund remaining amount',
            )}
          </button>
        </form>
      )}
      {pendingAmount !== undefined && (
        <ConfirmDialog
          title="Confirm this refund?"
          subject={formatMoney(pendingAmount, payment.currency)}
          description="This records a refund against the selected payment and increases the remaining rental balance. No automatic bank transfer is made."
          confirmLabel="Confirm refund"
          isPending={mutation.isPending}
          onCancel={() => setPendingAmount(undefined)}
          onConfirm={() => mutation.mutate(pendingAmount)}
        />
      )}
      {mutation.isError && <ErrorPanel error={mutation.error} />}
    </QueryPanel>
  );
}
