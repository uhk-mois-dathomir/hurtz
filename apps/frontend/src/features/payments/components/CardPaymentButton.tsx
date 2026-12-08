import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { useT } from '../../../shared/i18n/translate';
import { formatMoney } from '../../../shared/utils/money';
import { recordCardPayment } from '../api/payments.api';
import { useCardGateway } from '../hooks/useCardGateway';
import { useStripeCheckout } from '../hooks/useStripeCheckout';
import { PaymentGatewayDialog } from './PaymentGatewayDialog';

interface CardPaymentButtonProps {
  readonly reservationId: string;
  readonly reference: string;
  readonly amount: number;
  readonly currency: string;
  readonly label?: string;
  readonly appearance?: 'primary' | 'secondary';
}

/**
 * Pays a reservation by card. With Stripe configured the customer is sent to
 * the hosted test-mode checkout and comes back to the reservation detail, where
 * the server verifies the payment. Otherwise the built-in demo gateway opens.
 * Either way the server accepts exactly the balance it reported, so a failed
 * or abandoned attempt records nothing.
 */
export function CardPaymentButton({
  reservationId,
  reference,
  amount,
  currency,
  label = 'Pay by card',
  appearance = 'primary',
}: CardPaymentButtonProps) {
  const tr = useT();
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);
  const gateway = useCardGateway();
  const checkout = useStripeCheckout();

  const pay = (): void => {
    if (gateway.data !== 'STRIPE') {
      setOpen(true);
      return;
    }
    checkout.mutate({ reservationId, amount, returnPath: `/reservations/${reservationId}` });
  };

  return (
    <>
      <button
        className={appearance === 'primary' ? 'wa-brand wa-accent' : 'wa-neutral wa-outlined'}
        type="button"
        // After a successful request the browser is already leaving for the gateway.
        disabled={gateway.data === undefined || checkout.isPending || checkout.isSuccess}
        onClick={pay}
      >
        <wa-icon name="credit-card"></wa-icon>
        <span>
          {tr(
            checkout.isPending || checkout.isSuccess
              ? 'Redirecting to the payment gateway…'
              : label,
          )}{' '}
          ({formatMoney(amount, currency)})
        </span>
      </button>
      {gateway.isError && <ErrorPanel error={gateway.error} />}
      {checkout.isError && <ErrorPanel error={checkout.error} />}
      {isOpen && (
        <PaymentGatewayDialog
          amount={amount}
          currency={currency}
          reference={reference}
          onApproved={() => recordCardPayment({ reservationId, amount })}
          onClose={() => {
            setOpen(false);
            void invalidateRentalData(queryClient);
          }}
        />
      )}
    </>
  );
}
