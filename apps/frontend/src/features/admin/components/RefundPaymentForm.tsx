import { queryKeys } from '../../../shared/api/query-keys';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ApiError } from '../../../shared/api/http';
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
      form.reset();
      await onRefunded();
    },
    onError: async () => {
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
          className="wa-stack wa-gap-m"
          onSubmit={(event) => {
            void form.handleSubmit((values) => mutation.mutate(Number(values.amount)))(event);
          }}
        >
          <span className="muted">
            {tr('Refundable')}: {formatMoney(remainingCents / 100, payment.currency)}
          </span>
          <label>
            {tr('Refund amount')}
            <input inputMode="decimal" {...form.register('amount')} />
            <span className="field-error" role="alert">
              {tr(form.formState.errors.amount?.message ?? '')}
            </span>
          </label>
          <button className="wa-neutral wa-outlined" type="submit" disabled={isDisabled}>
            {tr('Refund amount')}
          </button>
          <button
            className="wa-neutral wa-outlined"
            type="button"
            disabled={isDisabled}
            onClick={() => mutation.mutate(remainingCents / 100)}
          >
            {tr(
              remainingCents === Math.round(payment.amount * 100)
                ? 'Refund in full'
                : 'Refund remaining amount',
            )}
          </button>
        </form>
      )}
      {mutation.isError && (
        <wa-callout variant="danger" size="s" role="alert">
          <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
          {mutation.error instanceof ApiError
            ? mutation.error.getLocalizedMessage()
            : mutation.error.message}
        </wa-callout>
      )}
    </QueryPanel>
  );
}
