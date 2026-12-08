import { useMutation } from '@tanstack/react-query';

import { createCheckoutSession, type CheckoutSessionInput } from '../api/payments.api';

/**
 * Sends the browser to the hosted Stripe Checkout page. Nothing is recorded
 * here: the payment is booked only after Stripe confirms it on the way back.
 */
export function useStripeCheckout() {
  return useMutation({
    mutationFn: async (input: CheckoutSessionInput) => {
      window.location.assign(await createCheckoutSession(input));
    },
  });
}
