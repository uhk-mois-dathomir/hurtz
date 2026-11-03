import { moneyInput } from '../../../shared/schemas/money-input';
import { useT } from '../../../shared/i18n/translate';
import { Pagination } from '../../../shared/components/Pagination';
import { ApiError } from '../../../shared/api/http';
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
  getReservationPayments,
  getReservationStatement,
  PaymentGatewayDialog,
  setPaymentStatus,
} from '../../payments';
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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isGatewayOpen, setGatewayOpen] = useState(false);

  const statementQuery = useQuery({
    queryKey: ['reservation-statement', reservationId],
    queryFn: () => getReservationStatement(reservationId),
  });
  const paymentsQuery = useQuery({
    queryKey: ['reservation-payments', reservationId, paymentPage],
    queryFn: () => getReservationPayments(reservationId, paymentPage),
  });

  const refresh = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['reservation-statement', reservationId] }),
      queryClient.invalidateQueries({ queryKey: ['reservation-payments', reservationId] }),
    ]);
  };

  const form = useForm<PaymentFormValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: { kind: 'RENTAL', method: 'CASH', amount: '' },
  });

  const statusMutation = useMutation({
    mutationFn: (input: { id: string; status: 'PAID' | 'FAILED' }) =>
      setPaymentStatus(input.id, { status: input.status }),
    onSuccess: refresh,
    onError: (error: Error) =>
      setErrorMessage(error instanceof ApiError ? error.getLocalizedMessage() : error.message),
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
      setErrorMessage(
        error instanceof ApiError
          ? error.getLocalizedMessage()
          : error instanceof Error
            ? error.message
            : 'Could not record the payment',
      );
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
    const payment = await createPayment({
      reservationId,
      kind: 'RENTAL',
      method: 'SIMULATED',
      amount: outstanding,
    });
    await setPaymentStatus(payment.id, { status: 'PAID' });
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
            <wa-scroller>
              <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
                <thead>
                  <tr>
                    <th>{tr('Kind')}</th>
                    <th>{tr('Method')}</th>
                    <th>{tr('Amount')}</th>
                    <th>{tr('Status')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paymentsQuery.data?.items.map((payment) => (
                    <tr key={payment.id}>
                      <td>{tr(payment.kind)}</td>
                      <td>{tr(payment.method)}</td>
                      <td>{formatMoney(payment.amount, payment.currency)}</td>
                      <td>
                        {tr(payment.status)}
                        {payment.paidAt !== null && (
                          <span className="cell-sub">{formatDateTime(payment.paidAt)}</span>
                        )}
                      </td>
                      <td>
                        {payment.status === 'PENDING' && (
                          <div className="wa-cluster wa-gap-s">
                            <button
                              className="wa-brand wa-filled"
                              type="button"
                              disabled={statusMutation.isPending}
                              onClick={() =>
                                statusMutation.mutate({ id: payment.id, status: 'PAID' })
                              }
                            >
                              <wa-icon name="check"></wa-icon>
                              <span>{tr('Mark paid')}</span>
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
                        {payment.status === 'PAID' && payment.kind !== 'REFUND' && (
                          <RefundPaymentForm payment={payment} onRefunded={refresh} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </wa-scroller>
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

        {errorMessage !== null && (
          <wa-callout variant="danger" role="alert">
            <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
            {errorMessage}
          </wa-callout>
        )}

        {outstanding > 0 && (
          <div className="wa-stack wa-gap-s wa-align-items-start">
            <button
              className="wa-brand wa-filled"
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
            className="wa-brand wa-filled"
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
