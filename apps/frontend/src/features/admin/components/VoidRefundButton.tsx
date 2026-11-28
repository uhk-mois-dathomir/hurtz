import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ConfirmDialog } from '../../../shared/components/ConfirmDialog';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { useT } from '../../../shared/i18n/translate';
import { formatMoney } from '../../../shared/utils/money';
import { voidRefund, type Payment } from '../../payments';
export function VoidRefundButton({
  payment,
  onVoided,
}: {
  readonly payment: Payment;
  readonly onVoided: () => Promise<void>;
}) {
  const tr = useT();
  const [confirming, setConfirming] = useState(false);
  const mutation = useMutation({
    mutationFn: () => voidRefund(payment.id),
    onSuccess: async () => {
      setConfirming(false);
      await onVoided();
    },
    onError: () => setConfirming(false),
  });
  return (
    <div className="wa-stack wa-gap-m">
      <button
        type="button"
        className="wa-neutral wa-outlined"
        disabled={mutation.isPending}
        onClick={() => {
          mutation.reset();
          setConfirming(true);
        }}
      >
        {tr('Void mistaken refund')}
      </button>
      {mutation.isError && <ErrorPanel error={mutation.error} />}
      {confirming && (
        <ConfirmDialog
          title="Void this refund?"
          subject={formatMoney(payment.amount, payment.currency)}
          description="This corrects only the Hurtz record; it does not transfer money. Use it only for a refund entered by mistake. The original refund remains in the audit history."
          confirmLabel="Void mistaken refund"
          isPending={mutation.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={() => mutation.mutate()}
        />
      )}
    </div>
  );
}
