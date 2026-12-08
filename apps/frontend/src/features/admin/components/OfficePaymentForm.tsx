import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { useT } from '../../../shared/i18n/translate';
import { moneyInput } from '../../../shared/schemas/money-input';
import { formatMoney } from '../../../shared/utils/money';
import {
  PaymentGatewayDialog,
  recordCardPayment,
  useCardGateway,
  useStripeCheckout,
  recordOfficePayment,
  type OfficePaymentMethod,
  type PaymentStatement,
} from '../../payments';

interface OfficePaymentFormProps {
  readonly statement: PaymentStatement;
  readonly reference: string;
  readonly onRecorded: () => Promise<void>;
}

const CENTS_PER_UNIT = 100;

/**
 * One form for every way the rental office collects rent. The amount starts at
 * the outstanding balance and may be lowered for a partial payment; staff confirm
 * cash or a transfer they actually received, or run the card through Stripe in test
 * mode (the built-in demo gateway when Stripe is not configured).
 */
export function OfficePaymentForm({ statement, reference, onRecorded }: OfficePaymentFormProps) {
  const tr = useT();
  const [error, setError] = useState<Error | null>(null);
  const [cardAmount, setCardAmount] = useState<number>();
  const remainingCents = Math.round(statement.remainingAmount * CENTS_PER_UNIT);
  const schema = z.object({
    amount: moneyInput(0.01, 'Amount must be between 0.01 and 99,999,999.99').refine(
      (value) => Math.round(Number(value) * CENTS_PER_UNIT) <= remainingCents,
      'Amount exceeds the remaining balance',
    ),
  });
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { amount: statement.remainingAmount.toFixed(2) },
  });

  const recordReceived = (method: OfficePaymentMethod) =>
    form.handleSubmit(async ({ amount }) => {
      setError(null);
      try {
        await recordOfficePayment({
          reservationId: statement.reservationId,
          method,
          amount: Number(amount),
        });
        await onRecorded();
      } catch (caught: unknown) {
        setError(caught instanceof Error ? caught : new Error('Could not record the payment'));
      }
    });

  const gateway = useCardGateway();
  const checkout = useStripeCheckout();
  const isStripe = gateway.data === 'STRIPE';

  const openGateway = form.handleSubmit(({ amount }) => {
    setError(null);
    if (!isStripe) {
      setCardAmount(Number(amount));
      return;
    }
    // Stripe returns to this reservation, where the server verifies the payment.
    checkout.mutate({
      reservationId: statement.reservationId,
      amount: Number(amount),
      returnPath: `/admin/reservations/${statement.reservationId}`,
    });
  });

  // The gateway renders its own <form>, so it stays outside this one: nested
  // forms make the browser submit the outer form instead of the card form.
  return (
    <>
      <form noValidate className="wa-stack wa-gap-m" onSubmit={(event) => event.preventDefault()}>
        <h3>{tr('Collect payment')}</h3>
        <div className="wa-split">
          <span className="muted">{tr('Remaining to pay')}</span>
          <strong className="price-large">
            {formatMoney(statement.remainingAmount, statement.currency)}
          </strong>
        </div>
        <label>
          {tr('Amount')} ({statement.currency})
          <input inputMode="decimal" {...form.register('amount')} />
          <span className="field-error">{tr(form.formState.errors.amount?.message ?? '')}</span>
        </label>
        <small className="muted">{tr('Lower the amount to record a partial payment.')}</small>
        <div className="wa-cluster wa-gap-s">
          <button
            className="wa-brand wa-accent"
            type="button"
            disabled={form.formState.isSubmitting}
            onClick={() => void recordReceived('CASH')()}
          >
            <wa-icon name="money-bill-wave"></wa-icon>
            <span>{tr('Confirm cash received')}</span>
          </button>
          <button
            className="wa-brand wa-outlined"
            type="button"
            disabled={form.formState.isSubmitting}
            onClick={() => void recordReceived('BANK_TRANSFER')()}
          >
            <wa-icon name="building-columns"></wa-icon>
            <span>{tr('Confirm transfer received')}</span>
          </button>
          <button
            className="wa-neutral wa-outlined"
            type="button"
            disabled={
              form.formState.isSubmitting ||
              gateway.data === undefined ||
              checkout.isPending ||
              checkout.isSuccess
            }
            onClick={() => void openGateway()}
          >
            <wa-icon name="credit-card"></wa-icon>
            <span>
              {tr(
                isStripe ? 'Pay by card through Stripe (test mode)' : 'Open demo payment gateway',
              )}
            </span>
          </button>
        </div>
        {error !== null && <ErrorPanel error={error} />}
        {checkout.isError && <ErrorPanel error={checkout.error} />}
      </form>
      {cardAmount !== undefined && (
        <PaymentGatewayDialog
          amount={cardAmount}
          currency={statement.currency}
          reference={reference}
          onApproved={() =>
            recordCardPayment({ reservationId: statement.reservationId, amount: cardAmount })
          }
          onClose={() => {
            setCardAmount(undefined);
            void onRecorded();
          }}
        />
      )}
    </>
  );
}
