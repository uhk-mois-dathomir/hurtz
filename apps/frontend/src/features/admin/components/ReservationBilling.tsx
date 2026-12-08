import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { queryKeys } from '../../../shared/api/query-keys';
import { useT } from '../../../shared/i18n/translate';
import { Pagination } from '../../../shared/components/Pagination';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import {
  BillingSummary,
  CheckoutReturnNotice,
  getReservationPayments,
  setPaymentStatus,
  useReservationStatement,
} from '../../payments';
import { OfficePaymentForm } from './OfficePaymentForm';
import { VoidRefundButton } from './VoidRefundButton';
import { RefundPaymentForm } from './RefundPaymentForm';

interface ReservationBillingProps {
  readonly id?: string;
  readonly reservationId: string;
  readonly reservationNumber: string;
}

export function ReservationBilling({
  id,
  reservationId,
  reservationNumber,
}: ReservationBillingProps) {
  const tr = useT();
  const queryClient = useQueryClient();
  const [paymentPage, setPaymentPage] = useState(1);
  const [errorMessage, setErrorMessage] = useState<Error | null>(null);

  const statementQuery = useReservationStatement(reservationId);
  const paymentsQuery = useQuery({
    queryKey: [queryKeys.reservationPayments, reservationId, paymentPage],
    queryFn: () => getReservationPayments(reservationId, paymentPage),
  });

  const refresh = async (): Promise<void> => {
    await invalidateRentalData(queryClient);
  };

  const statusMutation = useMutation({
    mutationFn: (input: { id: string; status: 'PAID' | 'FAILED' }) =>
      setPaymentStatus(input.id, { status: input.status }),
    onSuccess: refresh,
    onError: (error: Error) => setErrorMessage(error),
  });

  const statement = statementQuery.data;

  return (
    <wa-card id={id}>
      <h2 slot="header">{tr('Payments')}</h2>
      <div className="wa-stack wa-gap-m">
        <CheckoutReturnNotice />
        <QueryPanel
          isPending={statementQuery.isPending}
          error={statementQuery.error}
          loadingLabel={tr('Loading statement…')}
        >
          {statement !== undefined && <BillingSummary statement={statement} />}
        </QueryPanel>

        {statement !== undefined && statement.overpaidAmount > 0 && (
          <wa-callout variant="warning">
            <wa-icon slot="icon" name="rotate-left"></wa-icon>
            {tr('Refund the overpayment to the customer from one of the payments below.')}{' '}
            <strong>{formatMoney(statement.overpaidAmount, statement.currency)}</strong>
          </wa-callout>
        )}

        {statement?.canCollectPayment === true && (
          <OfficePaymentForm
            key={statement.remainingAmount}
            statement={statement}
            reference={reservationNumber}
            onRecorded={refresh}
          />
        )}

        <wa-divider></wa-divider>
        <h3>{tr('Payment history')}</h3>
        <QueryPanel
          isPending={paymentsQuery.isPending}
          error={paymentsQuery.error}
          loadingLabel={tr('Loading payments…')}
        >
          {paymentsQuery.data?.items.length === 0 ? (
            <p className="muted">{tr('No payments recorded.')}</p>
          ) : (
            <div className="wa-stack wa-gap-m">
              {paymentsQuery.data?.items.map((payment) => (
                <wa-card key={payment.id} className="payment-record">
                  <div className="wa-stack wa-gap-m">
                    <div className="wa-split payment-record-heading">
                      <strong>{tr(payment.kind)}</strong>
                      <strong className="payment-amount">
                        {formatMoney(payment.amount, payment.currency)}
                      </strong>
                    </div>
                    <dl className="spec-grid">
                      <div>
                        <dt>{tr('Method')}</dt>
                        <dd>
                          {tr(payment.method)}
                          {payment.provider === 'STRIPE' && ` · ${tr('Stripe (test mode)')}`}
                        </dd>
                      </div>
                      <div>
                        <dt>{tr('Status')}</dt>
                        <dd>{tr(payment.status)}</dd>
                      </div>
                    </dl>
                    <p className="muted">
                      {tr('Created')}: {formatDateTime(payment.createdAt)}
                    </p>
                    {payment.paidAt && (
                      <p className="muted">
                        {tr('Paid')}: {formatDateTime(payment.paidAt)}
                      </p>
                    )}
                    {payment.voidedAt && (
                      <p className="muted">
                        {tr('Voided at')}: {formatDateTime(payment.voidedAt)}
                      </p>
                    )}
                    {payment.status === 'PENDING' && (
                      <div className="wa-cluster wa-gap-m">
                        <button
                          className="wa-brand wa-accent"
                          type="button"
                          disabled={statusMutation.isPending}
                          onClick={() => statusMutation.mutate({ id: payment.id, status: 'PAID' })}
                        >
                          {tr('Mark paid')}
                        </button>
                        <button
                          className="wa-neutral wa-outlined"
                          type="button"
                          disabled={statusMutation.isPending}
                          onClick={() =>
                            statusMutation.mutate({ id: payment.id, status: 'FAILED' })
                          }
                        >
                          {tr('Failed')}
                        </button>
                      </div>
                    )}
                    {payment.status === 'PAID' && payment.kind === 'RENTAL' && (
                      <>
                        {payment.provider !== null && (
                          <small className="muted">
                            {tr(
                              'A refund of this payment is sent back to the card through Stripe.',
                            )}
                          </small>
                        )}
                        <RefundPaymentForm payment={payment} onRefunded={refresh} />
                      </>
                    )}
                    {/* Money the gateway already returned to the card cannot be taken back. */}
                    {payment.status === 'PAID' &&
                      payment.kind === 'REFUND' &&
                      payment.provider === null && (
                        <VoidRefundButton payment={payment} onVoided={refresh} />
                      )}
                  </div>
                </wa-card>
              ))}
            </div>
          )}
        </QueryPanel>

        {paymentsQuery.data !== undefined && (
          <Pagination
            page={paymentsQuery.data.page}
            limit={paymentsQuery.data.limit}
            total={paymentsQuery.data.total}
            hasMore={paymentsQuery.data.hasMore}
            onPageChange={setPaymentPage}
          />
        )}

        {errorMessage !== null && <ErrorPanel error={errorMessage} />}
      </div>
    </wa-card>
  );
}
