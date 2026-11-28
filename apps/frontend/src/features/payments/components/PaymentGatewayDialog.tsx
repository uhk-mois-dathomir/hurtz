import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { useT } from '../../../shared/i18n/translate';
import { formatMoney } from '../../../shared/utils/money';
import {
  APPROVED_DEMO_CARD,
  cardDigits,
  createAuthorisationCode,
  DECLINED_DEMO_CARD,
  formatCardNumber,
  isExpiryValid,
  isLuhnValid,
  lastFourDigits,
} from '../utils/demo-card';

/** How long the fake authorisation pretends to talk to an issuer. */
const AUTHORISATION_MS = 1600;

const cardSchema = z.object({
  cardholder: z.string().trim().min(2, 'Enter the name printed on the card'),
  cardNumber: z.string().refine(isLuhnValid, 'Enter a valid card number'),
  expiry: z.string().refine((value) => isExpiryValid(value), 'Enter a valid expiry date'),
  securityCode: z.string().regex(/^\d{3,4}$/, 'Enter the 3 or 4 digit security code'),
});

type CardForm = z.infer<typeof cardSchema>;

type GatewayPhase =
  | { readonly status: 'form' }
  | { readonly status: 'authorising' }
  | { readonly status: 'declined'; readonly reason: string }
  | { readonly status: 'approved'; readonly code: string; readonly maskedCard: string };

interface PaymentGatewayDialogProps {
  readonly amount: number;
  readonly currency: string;
  readonly reference: string;
  /** Records the payment once the simulated issuer approves it. */
  readonly onApproved: () => Promise<unknown>;
  readonly onClose: () => void;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * A deliberately fake payment gateway, used to demonstrate the card-present
 * flow without a payment provider. It is labelled as a simulation everywhere it
 * is visible, and the card details it collects stay in this component: only the
 * amount and the simulated authorisation code reach the backend.
 */
export function PaymentGatewayDialog({
  amount,
  currency,
  reference,
  onApproved,
  onClose,
}: PaymentGatewayDialogProps) {
  const tr = useT();
  const [phase, setPhase] = useState<GatewayPhase>({ status: 'form' });
  const form = useForm<CardForm>({
    resolver: zodResolver(cardSchema),
    defaultValues: { cardholder: '', cardNumber: '', expiry: '', securityCode: '' },
  });

  const authorise = form.handleSubmit(async (values) => {
    setPhase({ status: 'authorising' });
    await delay(AUTHORISATION_MS);

    if (cardDigits(values.cardNumber) === DECLINED_DEMO_CARD) {
      setPhase({ status: 'declined', reason: 'The issuer declined this card.' });
      return;
    }

    try {
      await onApproved();
    } catch {
      setPhase({ status: 'declined', reason: 'The payment could not be recorded.' });
      return;
    }
    setPhase({
      status: 'approved',
      // Stands in for the issuer's reference, shown so the operator can quote it.
      code: createAuthorisationCode(),
      maskedCard: lastFourDigits(values.cardNumber),
    });
  });

  const isBusy = phase.status === 'authorising';

  return (
    <wa-dialog
      open
      label={tr('Simulated payment gateway')}
      onwa-hide={() => {
        if (!isBusy) onClose();
      }}
    >
      <div className="wa-stack wa-gap-m">
        <wa-callout variant="warning">
          <wa-icon slot="icon" name="triangle-exclamation"></wa-icon>
          <strong>{tr('This is a simulation, not a real payment gateway.')}</strong>
          <p className="muted">
            {tr(
              'No money moves and no card data leaves this page. Never enter the details of a real card here.',
            )}
          </p>
        </wa-callout>

        <div className="gateway-summary wa-split">
          <span className="wa-cluster wa-gap-2xs">
            <wa-icon name="lock"></wa-icon>
            {tr('HurtzPay demo')}
          </span>
          <strong className="price-large">{formatMoney(amount, currency)}</strong>
        </div>
        <p className="muted">
          {tr('Reference')}: {reference}
        </p>

        {phase.status === 'authorising' && (
          <div className="wa-stack wa-gap-s" role="status">
            <p>{tr('Contacting the simulated issuer…')}</p>
            <wa-progress-bar indeterminate></wa-progress-bar>
          </div>
        )}

        {phase.status === 'declined' && (
          <wa-callout variant="danger" role="alert">
            <wa-icon slot="icon" name="circle-xmark"></wa-icon>
            {tr(phase.reason)}
          </wa-callout>
        )}

        {phase.status === 'approved' && (
          <wa-callout variant="success" role="status">
            <wa-icon slot="icon" name="circle-check"></wa-icon>
            <strong>{tr('Payment approved and recorded.')}</strong>
            <p className="muted">
              {tr('Card')} ···· {phase.maskedCard} · {tr('Authorisation')} {phase.code}
            </p>
          </wa-callout>
        )}

        {phase.status !== 'approved' && (
          <form
            noValidate
            id="gateway-form"
            className="wa-stack wa-gap-m"
            onSubmit={(event) => {
              void authorise(event);
            }}
          >
            <label>
              {tr('Cardholder name')}
              <input
                autoComplete="off"
                disabled={isBusy}
                placeholder="Jan Novák"
                {...form.register('cardholder')}
              />
              <span className="field-error">
                {tr(form.formState.errors.cardholder?.message ?? '')}
              </span>
            </label>
            <label>
              {tr('Card number')}
              <input
                autoComplete="off"
                inputMode="numeric"
                disabled={isBusy}
                placeholder={formatCardNumber(APPROVED_DEMO_CARD)}
                {...form.register('cardNumber', {
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                    form.setValue('cardNumber', formatCardNumber(event.target.value));
                  },
                })}
              />
              <span className="field-error">
                {tr(form.formState.errors.cardNumber?.message ?? '')}
              </span>
            </label>
            <div className="form-grid">
              <label>
                {tr('Expiry date')}
                <input
                  autoComplete="off"
                  inputMode="numeric"
                  disabled={isBusy}
                  placeholder="12/30"
                  {...form.register('expiry')}
                />
                <span className="field-error">
                  {tr(form.formState.errors.expiry?.message ?? '')}
                </span>
              </label>
              <label>
                {tr('Security code')}
                <input
                  autoComplete="off"
                  inputMode="numeric"
                  maxLength={4}
                  disabled={isBusy}
                  placeholder="123"
                  {...form.register('securityCode')}
                />
                <span className="field-error">
                  {tr(form.formState.errors.securityCode?.message ?? '')}
                </span>
              </label>
            </div>
            <wa-details summary={tr('Demo cards')}>
              <ul className="muted">
                <li>
                  {formatCardNumber(APPROVED_DEMO_CARD)} · {tr('always approved')}
                </li>
                <li>
                  {formatCardNumber(DECLINED_DEMO_CARD)} · {tr('always declined')}
                </li>
              </ul>
            </wa-details>
          </form>
        )}
      </div>

      {phase.status === 'approved' ? (
        <button slot="footer" className="wa-brand wa-accent" type="button" onClick={onClose}>
          {tr('Done')}
        </button>
      ) : (
        <button
          slot="footer"
          className="wa-brand wa-accent"
          type="submit"
          form="gateway-form"
          disabled={isBusy}
        >
          <wa-icon name="credit-card"></wa-icon>
          <span>
            {isBusy ? tr('Authorising…') : `${tr('Pay')} ${formatMoney(amount, currency)}`}
          </span>
        </button>
      )}
      {phase.status !== 'approved' && (
        <button
          slot="footer"
          className="wa-neutral wa-outlined"
          type="button"
          disabled={isBusy}
          onClick={onClose}
        >
          {tr('Cancel')}
        </button>
      )}
    </wa-dialog>
  );
}
