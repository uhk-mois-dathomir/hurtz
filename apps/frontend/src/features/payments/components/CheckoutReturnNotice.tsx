import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';

import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { useT } from '../../../shared/i18n/translate';
import { confirmCheckoutSession, type CheckoutSessionResult } from '../api/payments.api';

const CHECKOUT_PARAM = 'checkout';
const SESSION_PARAM = 'session_id';

/** Deliberately outside the shared query keys: refreshing rental data must not repeat it. */
const CHECKOUT_CONFIRMATION_KEY = 'checkout-confirmation';

interface Outcome {
  readonly variant: 'success' | 'warning' | 'neutral';
  readonly icon: string;
  readonly message: string;
}

const OUTCOMES: Readonly<Record<CheckoutSessionResult['status'], Outcome>> = {
  PAID: {
    variant: 'success',
    icon: 'circle-check',
    message: 'Payment received. Thank you, your reservation is paid.',
  },
  OPEN: {
    variant: 'warning',
    icon: 'hourglass-half',
    message: 'The payment has not been completed yet. Nothing was charged.',
  },
  EXPIRED: {
    variant: 'warning',
    icon: 'clock',
    message: 'The payment page expired before the payment was made. Start the payment again.',
  },
  REFUNDED: {
    variant: 'warning',
    icon: 'rotate-left',
    message:
      'The balance changed while you were paying, so the payment was sent back to your card. Check the updated amount below.',
  },
};

const CANCELLED: Outcome = {
  variant: 'neutral',
  icon: 'circle-info',
  message: 'The card payment was cancelled. Nothing was charged.',
};

/**
 * Shown on the page Stripe returns the customer to. The address only carries
 * the checkout session id; whether money arrived is decided by the server,
 * which asks Stripe and records the payment exactly once.
 */
export function CheckoutReturnNotice() {
  const tr = useT();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const outcome = searchParams.get(CHECKOUT_PARAM);
  const sessionId = outcome === 'success' ? searchParams.get(SESSION_PARAM) : null;

  const confirmation = useQuery({
    queryKey: [CHECKOUT_CONFIRMATION_KEY, sessionId],
    queryFn: async () => {
      const result = await confirmCheckoutSession(sessionId ?? '');
      await invalidateRentalData(queryClient);
      return result;
    },
    enabled: sessionId !== null,
    staleTime: Infinity,
    retry: false,
  });

  const dismiss = (): void => {
    const next = new URLSearchParams(searchParams);
    next.delete(CHECKOUT_PARAM);
    next.delete(SESSION_PARAM);
    setSearchParams(next, { replace: true });
  };

  if (outcome !== 'success' && outcome !== 'cancelled') return null;
  if (sessionId !== null && confirmation.isPending) {
    return (
      <wa-callout variant="neutral" role="status">
        <wa-spinner slot="icon"></wa-spinner>
        {tr('Verifying the payment with the gateway…')}
      </wa-callout>
    );
  }
  if (confirmation.isError) {
    return (
      <ErrorPanel
        error={confirmation.error}
        onRetry={() => void confirmation.refetch()}
        isRetrying={confirmation.isFetching}
      />
    );
  }
  const shown = confirmation.data === undefined ? CANCELLED : OUTCOMES[confirmation.data.status];
  return (
    <wa-callout variant={shown.variant} role="status">
      <wa-icon slot="icon" name={shown.icon}></wa-icon>
      <div className="wa-split wa-gap-s">
        <span>{tr(shown.message)}</span>
        <button className="wa-neutral wa-outlined wa-size-s" type="button" onClick={dismiss}>
          {tr('Dismiss')}
        </button>
      </div>
    </wa-callout>
  );
}
