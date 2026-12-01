import { PaymentStatusTag } from '../../../shared/components/PaymentStatusTag';
import { useT } from '../../../shared/i18n/translate';
import { formatMoney } from '../../../shared/utils/money';
import type { PaymentStatement } from '../api/payments.api';

interface BillingSummaryProps {
  readonly statement: PaymentStatement;
}

/**
 * Renders the settlement exactly as the server computed it: the browser never
 * adds up payments, so customer and staff always see the same figures.
 */
export function BillingSummary({ statement }: BillingSummaryProps) {
  const tr = useT();
  const money = (amount: number) => formatMoney(amount, statement.currency);
  const hasPriceChanged = statement.priceChange !== 0;
  const isNothingOwed = statement.amountDue !== statement.currentPrice;

  return (
    <div className="wa-stack wa-gap-m">
      <div className="wa-split">
        <span className="muted">{tr('Payment status')}</span>
        <PaymentStatusTag status={statement.paymentStatus} />
      </div>
      <dl className="billing-lines">
        {hasPriceChanged && (
          <>
            <div>
              <dt>{tr('Original price')}</dt>
              <dd>{money(statement.bookedPrice)}</dd>
            </div>
            <div>
              <dt>{tr('Price change')}</dt>
              <dd>
                {statement.priceChange > 0 ? '+' : ''}
                {money(statement.priceChange)}
              </dd>
            </div>
          </>
        )}
        <div>
          <dt>{tr(hasPriceChanged ? 'Current price' : 'Rental price')}</dt>
          <dd>{money(statement.currentPrice)}</dd>
        </div>
        {isNothingOwed && (
          <div>
            <dt>{tr('Amount due')}</dt>
            <dd>{money(statement.amountDue)}</dd>
          </div>
        )}
        <div>
          <dt>{tr('Total paid')}</dt>
          <dd>{money(statement.totalPaid)}</dd>
        </div>
        <div>
          <dt>{tr('Refunded to the customer')}</dt>
          <dd>{money(statement.totalRefunded)}</dd>
        </div>
        {statement.overpaidAmount > 0 ? (
          <div className="billing-total">
            <dt>{tr('Overpayment to refund')}</dt>
            <dd className="price-large">{money(statement.overpaidAmount)}</dd>
          </div>
        ) : (
          <div className="billing-total">
            <dt>{tr('Remaining to pay')}</dt>
            <dd className="price-large">{money(statement.remainingAmount)}</dd>
          </div>
        )}
      </dl>
      {isNothingOwed && (
        <p className="muted">
          {tr('A cancelled or missed booking owes no rent; any payment received is refundable.')}
        </p>
      )}
    </div>
  );
}
