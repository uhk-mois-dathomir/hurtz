import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { queryKeys } from '../../../shared/api/query-keys';
import { moneyInput } from '../../../shared/schemas/money-input';
import { useT } from '../../../shared/i18n/translate';
import { Pagination } from '../../../shared/components/Pagination';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import {
  createPayment,
  recordSimulatedPayment,
  getReservationPayments,
  getReservationStatement,
  PaymentGatewayDialog,
  setPaymentStatus,
} from '../../payments';
import { VoidRefundButton } from './VoidRefundButton';
import { RefundPaymentForm } from './RefundPaymentForm';

const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'SIMULATED'] as const;

const paymentSchema = z.object({
  kind: z.literal('RENTAL'),
  method: z.enum(PAYMENT_METHODS),
  amount: moneyInput(0.01, 'Amount must be between 0.01 and 99,999,999.99'),
});

type PaymentFormValues = z.infer<typeof paymentSchema>;

interface ReservationBillingProps {
  readonly reservationId: string;
  readonly currency: string;
}

export function ReservationBilling({ reservationId, currency }: ReservationBillingProps) {
  const tr = useT();
  const queryClient = useQueryClient();
  const [paymentPage, setPaymentPage] = useState(1);
  const [errorMessage, setErrorMessage] = useState<Error | null>(null);
  const [isGatewayOpen, setGatewayOpen] = useState(false);

  const statementQuery = useQuery({
    queryKey: [queryKeys.reservationStatement, reservationId],
    queryFn: () => getReservationStatement(reservationId),
  });
  const paymentsQuery = useQuery({
    queryKey: [queryKeys.reservationPayments, reservationId, paymentPage],
    queryFn: () => getReservationPayments(reservationId, paymentPage),
  });

  const refresh = async (): Promise<void> => {
    await invalidateRentalData(queryClient);
  };

  const form = useForm<PaymentFormValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: { kind: 'RENTAL', method: 'CASH', amount: '' },
  });

  const statusMutation = useMutation({
    mutationFn: (input: { id: string; status: 'PAID' | 'FAILED' }) =>
      setPaymentStatus(input.id, { status: input.status }),
    onSuccess: refresh,
    onError: (error: Error) => setErrorMessage(error),
  });

  const submit = form.handleSubmit(async (values) => {
    setErrorMessage(null);
    try {
      await createPayment({
        reservationId,
        kind: values.kind,
        method: values.method,
        amount: Number(values.amount),
      });
      form.reset({ kind: values.kind, method: values.method, amount: '' });
      await refresh();
    } catch (error: unknown) {
      setErrorMessage(error instanceof Error ? error : new Error('Could not record the payment'));
    }
  });

  const statement = statementQuery.data;
  const outstanding = statement?.rentalRemaining ?? 0;

  /**
   * The simulated gateway only reports an authorisation; the payment itself is
   * recorded through the same endpoint the manual form uses, so the audit trail
   * and the statement stay the single source of truth.
   */
  const recordGatewayPayment = async (): Promise<void> => {
    setErrorMessage(null);
    await recordSimulatedPayment({
      reservationId,
      kind: 'RENTAL',
      method: 'SIMULATED',
      amount: outstanding,
    });
    await refresh();
  };

  return (
    <wa-card>
      <h2 slot="header">{tr('Payments')}</h2>
      <div className="wa-stack wa-gap-m">
        <QueryPanel
          isPending={statementQuery.isPending}
          error={statementQuery.error}
          loadingLabel={tr('Loading statement…')}
        >
          {statement !== undefined && (
            <dl className="spec-grid">
              <div>
                <dt className="muted">{tr('Total due')}</dt>
                <dd className="price-large">
                  {formatMoney(statement.totalDue, statement.currency)}
                </dd>
              </div>
              <div>
                <dt className="muted">{tr('Rent remaining')}</dt>
                <dd>{formatMoney(statement.rentalRemaining, statement.currency)}</dd>
              </div>
            </dl>
          )}
        </QueryPanel>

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
                        <dd>{tr(payment.method)}</dd>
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
                      <RefundPaymentForm payment={payment} onRefunded={refresh} />
                    )}
                    {payment.status === 'PAID' && payment.kind === 'REFUND' && (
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

        {outstanding > 0 && (
          <div className="wa-stack wa-gap-s wa-align-items-start">
            <button
              className="wa-brand wa-accent"
              type="button"
              onClick={() => {
                setErrorMessage(null);
                setGatewayOpen(true);
              }}
            >
              <wa-icon name="credit-card"></wa-icon>
              <span>
                {tr('Pay by card')} ({formatMoney(outstanding, currency)})
              </span>
            </button>
            <small className="muted">
              {tr('Opens a simulated payment gateway. No real payment is taken.')}
            </small>
          </div>
        )}

        {isGatewayOpen && (
          <PaymentGatewayDialog
            amount={outstanding}
            currency={currency}
            reference={reservationId}
            onApproved={recordGatewayPayment}
            onClose={() => setGatewayOpen(false)}
          />
        )}

        <wa-divider></wa-divider>

        <form
          noValidate
          className="wa-stack wa-gap-m"
          onSubmit={(event) => {
            void submit(event);
          }}
        >
          <h3>
            {tr('Record a payment')} ({currency})
          </h3>
          <div className="form-grid">
            <label>
              {tr('Kind')}
              <select {...form.register('kind')}>
                <option value="RENTAL">{tr('Rental')}</option>
              </select>
            </label>
            <label>
              {tr('Method')}
              <select {...form.register('method')}>
                {PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {tr(method)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {tr('Amount')}
              <input inputMode="decimal" {...form.register('amount')} />
              <span className="field-error">{tr(form.formState.errors.amount?.message ?? '')}</span>
            </label>
          </div>
          <button
            className="wa-brand wa-accent"
            type="submit"
            disabled={form.formState.isSubmitting}
          >
            <wa-icon name="receipt"></wa-icon>
            <span>{tr(form.formState.isSubmitting ? 'Saving…' : 'Record a payment')}</span>
          </button>
        </form>
      </div>
    </wa-card>
  );
}
