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
  refundPayment,
  setPaymentStatus,
} from '../../payments/api/payments.api';

const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'SIMULATED'] as const;

const paymentSchema = z.object({
  kind: z.literal('RENTAL'),
  method: z.enum(PAYMENT_METHODS),
  amount: z
    .string()
    .refine(
      (value) => Number(value) >= 0.01 && Number(value) <= 99_999_999.99,
      'Amount must be between 0.01 and 99,999,999.99',
    ),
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

  const refundMutation = useMutation({
    mutationFn: (input: { id: string; amount: number }) =>
      refundPayment(input.id, { amount: input.amount }),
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

  return (
    <section className="detail-card stack-md">
      <h2>{tr('Payments')}</h2>

      <QueryPanel
        isPending={statementQuery.isPending}
        error={statementQuery.error}
        loadingLabel={tr('Loading statement…')}
      >
        {statement !== undefined && (
          <dl className="spec-grid">
            <div>
              <dt className="muted">{tr('Total due')}</dt>
              <dd className="price-large">{formatMoney(statement.totalDue, statement.currency)}</dd>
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
          <table className="fleet-table">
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
                      <>
                        <br />
                        <span className="muted">{formatDateTime(payment.paidAt)}</span>
                      </>
                    )}
                  </td>
                  <td>
                    {payment.status === 'PENDING' && (
                      <div className="card-actions">
                        <button
                          className="button button-primary"
                          type="button"
                          disabled={statusMutation.isPending}
                          onClick={() => statusMutation.mutate({ id: payment.id, status: 'PAID' })}
                        >
                          {tr('Mark paid')}
                        </button>
                        <button
                          className="button button-secondary"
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
                      <button
                        className="button button-secondary"
                        type="button"
                        disabled={refundMutation.isPending}
                        onClick={() =>
                          refundMutation.mutate({ id: payment.id, amount: payment.amount })
                        }
                      >
                        {tr('Refund in full')}{' '}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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

      {errorMessage !== null && <div className="error-panel">{errorMessage}</div>}

      <form
        className="fleet-editor stack-md"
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
          className="button button-primary"
          type="submit"
          disabled={form.formState.isSubmitting}
        >
          {tr(form.formState.isSubmitting ? 'Saving…' : 'Record a payment')}
        </button>
      </form>
    </section>
  );
}
