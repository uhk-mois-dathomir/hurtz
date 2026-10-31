import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ApiError } from '../../../shared/api/http';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { moneyInput } from '../../../shared/schemas/money-input';
import { formatMoney } from '../../../shared/utils/money';
import {
  getAllReservationPayments,
  refundPayment,
  refundableCents,
  type Payment,
} from '../../payments';

interface RefundPaymentFormProps {
  readonly payment: Payment;
  readonly onRefunded: () => Promise<void>;
}

export function RefundPaymentForm({ payment, onRefunded }: RefundPaymentFormProps) {
  const tr = useT();
  const paymentsQuery = useQuery({
    queryKey: ['reservation-payments', payment.reservationId, 'all'],
    queryFn: () => getAllReservationPayments(payment.reservationId),
  });
  const remainingCents = refundableCents(payment, paymentsQuery.data ?? []);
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
        <span>{tr('Fully refunded')}</span>
      ) : (
        <form
          className="stack-md"
          onSubmit={(event) => {
            void form.handleSubmit((values) => mutation.mutate(Number(values.amount)))(event);
          }}
        >
          <span>
            {tr('Refundable')}: {formatMoney(remainingCents / 100, payment.currency)}
          </span>
          <label>
            {tr('Refund amount')}
            <input inputMode="decimal" {...form.register('amount')} />
            <span className="field-error" role="alert">
              {tr(form.formState.errors.amount?.message ?? '')}
            </span>
          </label>
          <button className="button button-secondary" type="submit" disabled={isDisabled}>
            {tr('Refund amount')}
          </button>
          <button
            className="button button-secondary"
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
        <p className="error-panel" role="alert">
          {mutation.error instanceof ApiError
            ? mutation.error.getLocalizedMessage()
            : mutation.error.message}
        </p>
      )}
    </QueryPanel>
  );
}
