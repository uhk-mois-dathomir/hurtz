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
    queryKey: ['reservation-payments', reservationId, page],
    queryFn: () => getReservationPayments(reservationId, page),
  });
  return (
    <section className="stack-md">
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
          <article className="stack-md" key={payment.id}>
            <strong>
              {tr(payment.kind)} · {formatMoney(payment.amount, payment.currency)}
            </strong>
            <span>
              {tr(payment.status)} · {tr(payment.method)}
            </span>
            <span>
              {tr('Created')}: {formatDateTime(payment.createdAt)}
            </span>
            {payment.paidAt !== null && (
              <span>
                {tr('Paid')}: {formatDateTime(payment.paidAt)}
              </span>
            )}
          </article>
        ))}
      </QueryPanel>
      {paymentsQuery.data !== undefined && (
        <Pagination {...paymentsQuery.data} onPageChange={setPage} />
      )}
    </section>
  );
}
