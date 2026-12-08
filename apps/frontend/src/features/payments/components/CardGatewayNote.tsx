import { useT } from '../../../shared/i18n/translate';
import { useCardGateway } from '../hooks/useCardGateway';

/** Tells the payer which gateway takes the card and that no real money moves. */
export function CardGatewayNote({ suffix }: { readonly suffix?: string }) {
  const tr = useT();
  const gateway = useCardGateway();
  if (gateway.data === undefined) return null;
  return (
    <small className="muted">
      {tr(
        gateway.data === 'STRIPE'
          ? 'Stripe payment gateway in test mode · pay with test card 4242 4242 4242 4242, no real money is charged'
          : 'Demo payment gateway HurtzPay · no real money is charged',
      )}
      {suffix !== undefined && ` · ${tr(suffix)}`}
    </small>
  );
}
