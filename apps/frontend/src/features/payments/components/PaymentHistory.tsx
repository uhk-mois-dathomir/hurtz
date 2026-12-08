import { queryKeys } from '../../../shared/api/query-keys';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { getReservationPayments } from '../api/payments.api';

export function PaymentHistory({ reservationId }: { readonly reservationId: string }) {
  const tr = useT();
  const [page, setPage] = useState(1);
  const paymentsQuery = useQuery({
    queryKey: [queryKeys.reservationPayments, reservationId, page],
    queryFn: () => getReservationPayments(reservationId, page),
  });
  return (
    <section className="wa-stack wa-gap-m">
      <h3>{tr('Payment history')}</h3>
      <QueryPanel
        isPending={paymentsQuery.isPending}
        error={paymentsQuery.error}
        loadingLabel={tr('Loading payments…')}
      >
        {paymentsQuery.data?.items.length === 0 && (
          <p className="muted">{tr('No payments recorded.')}</p>
        )}
        {paymentsQuery.data?.items.map((payment) => (
          <wa-card key={payment.id} appearance="filled">
            <div className="wa-stack wa-gap-2xs">
              <div className="wa-split">
                <strong>{tr(payment.kind)}</strong>
                <strong>{formatMoney(payment.amount, payment.currency)}</strong>
              </div>
              <span className="muted">
                {tr(payment.status)} · {tr(payment.method)}
                {payment.provider === 'STRIPE' && ` · ${tr('Stripe (test mode)')}`}
              </span>
              <span className="muted">
                {tr('Created')}: {formatDateTime(payment.createdAt)}
              </span>
              {payment.voidedAt && (
                <span className="muted">
                  {tr('Voided at')}: {formatDateTime(payment.voidedAt)}
                </span>
              )}
              {payment.paidAt !== null && (
                <span className="muted">
                  {tr('Paid')}: {formatDateTime(payment.paidAt)}
                </span>
              )}
            </div>
          </wa-card>
        ))}
      </QueryPanel>
      {paymentsQuery.data !== undefined && (
        <Pagination {...paymentsQuery.data} onPageChange={setPage} />
      )}
    </section>
  );
}
