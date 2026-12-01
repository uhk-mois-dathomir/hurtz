import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { useT } from '../../../shared/i18n/translate';
import { formatMoney } from '../../../shared/utils/money';
import { recordCardPayment } from '../api/payments.api';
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
 * Opens the demo gateway for a reservation. The gateway only simulates the
 * authorisation; the payment itself is recorded on the server, which accepts
 * exactly the balance it reported, so a failed or abandoned attempt records nothing.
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

  return (
    <>
      <button
        className={appearance === 'primary' ? 'wa-brand wa-accent' : 'wa-neutral wa-outlined'}
        type="button"
        onClick={() => setOpen(true)}
      >
        <wa-icon name="credit-card"></wa-icon>
        <span>
          {tr(label)} ({formatMoney(amount, currency)})
        </span>
      </button>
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
