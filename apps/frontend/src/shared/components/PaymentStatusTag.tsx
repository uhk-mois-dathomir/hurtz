import type { ReservationPaymentStatus } from '../api/types';
import { useT } from '../i18n/translate';

type TagVariant = 'neutral' | 'success' | 'warning' | 'danger';

const PAYMENT_STATUS_VARIANTS: Readonly<Record<ReservationPaymentStatus, TagVariant>> = {
  UNPAID: 'danger',
  PARTIALLY_PAID: 'warning',
  PAID: 'success',
  OVERPAID: 'warning',
  NOTHING_DUE: 'neutral',
};

const PAYMENT_STATUS_LABELS: Readonly<Record<ReservationPaymentStatus, string>> = {
  UNPAID: 'Unpaid',
  PARTIALLY_PAID: 'Partially paid',
  PAID: 'Paid in full',
  OVERPAID: 'Overpaid · refund due',
  NOTHING_DUE: 'Nothing due',
};

interface PaymentStatusTagProps {
  readonly status: ReservationPaymentStatus;
}

/** The payment state the server derived for a booking; never computed in the browser. */
export function PaymentStatusTag({ status }: PaymentStatusTagProps) {
  const tr = useT();
  return (
    <wa-tag variant={PAYMENT_STATUS_VARIANTS[status]} appearance="filled-outlined" size="s" pill>
      {tr(PAYMENT_STATUS_LABELS[status])}
    </wa-tag>
  );
}
