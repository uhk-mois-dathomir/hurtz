import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { queryKeys } from '../../../shared/api/query-keys';
import { PageHeader } from '../../../shared/components/PageHeader';
import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { getAdminCustomers } from '../api/admin.api';

const CUSTOMERS_PAGE_SIZE = 25;
const pageSchema = z.coerce.number().int().min(1);

/** A lightweight customer directory for the rental office, not a CRM. */
export function AdminCustomersPage() {
  const tr = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('query') ?? '';
  const page = pageSchema.safeParse(searchParams.get('page')).data ?? 1;
  const [draft, setDraft] = useState(query);

  const customersQuery = useQuery({
    queryKey: [queryKeys.adminCustomers, query, page],
    queryFn: () => getAdminCustomers({ query, page, limit: CUSTOMERS_PAGE_SIZE }),
  });
  const customers = customersQuery.data;

  const navigateTo = (nextQuery: string, nextPage: number) => {
    const params = new URLSearchParams();
    if (nextQuery !== '') params.set('query', nextQuery);
    if (nextPage > 1) params.set('page', String(nextPage));
    setSearchParams(params);
  };

  return (
    <div className="wa-stack wa-gap-xl">
      <PageHeader
        title={tr('Customers')}
        description={tr('Find a customer, check their driver profile and open their bookings.')}
      >
        <Link className="wa-button wa-brand wa-accent" to="/admin/reservations/new">
          <wa-icon name="calendar-plus"></wa-icon>
          <span>{tr('New reservation')}</span>
        </Link>
      </PageHeader>

      <wa-card>
        <form
          className="wa-cluster wa-gap-s wa-align-items-end"
          onSubmit={(event) => {
            event.preventDefault();
            navigateTo(draft.trim(), 1);
          }}
        >
          <label>
            {tr('Search')}
            <input
              maxLength={120}
              placeholder={tr('Name or e-mail')}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <button className="wa-brand wa-accent" type="submit">
            <wa-icon name="magnifying-glass"></wa-icon>
            <span>{tr('Search')}</span>
          </button>
        </form>
      </wa-card>

      <QueryPanel
        isPending={customersQuery.isPending}
        error={customersQuery.error}
        loadingLabel={tr('Loading customers…')}
      >
        <section className="wa-stack wa-gap-m">
          <wa-scroller>
            <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
              <thead>
                <tr>
                  <th>{tr('Customer')}</th>
                  <th>{tr('Phone')}</th>
                  <th>{tr('Reservations')}</th>
                  <th>{tr('Unpaid')}</th>
                  <th>{tr('Driver profile')}</th>
                  <th aria-label={tr('Actions')} />
                </tr>
              </thead>
              <tbody>
                {customers?.items.map((customer) => (
                  <tr key={customer.userId}>
                    <td>
                      <Link to={`/admin/customers/${customer.userId}`}>
                        <strong>{customer.fullName}</strong>
                      </Link>
                      <span className="cell-sub">{customer.email}</span>
                    </td>
                    <td>{customer.phone ?? EMPTY_VALUE}</td>
                    <td>{customer.reservationCount}</td>
                    <td>
                      {customer.unpaidCount === 0 ? (
                        customer.unpaidCount
                      ) : (
                        <wa-tag variant="danger" size="s" pill>
                          {customer.unpaidCount}
                        </wa-tag>
                      )}
                    </td>
                    <td>
                      <wa-tag
                        variant={customer.isProfileComplete ? 'success' : 'warning'}
                        size="s"
                        pill
                      >
                        {tr(customer.isProfileComplete ? 'Complete' : 'Incomplete')}
                      </wa-tag>
                    </td>
                    <td>
                      <Link
                        className="wa-button wa-neutral wa-outlined wa-size-s"
                        to={`/admin/customers/${customer.userId}`}
                      >
                        {tr('Open')}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </wa-scroller>
          {customers?.items.length === 0 && (
            <wa-callout variant="neutral">
              <wa-icon slot="icon" name="user-slash"></wa-icon>
              {tr('No customer matches the search.')}
            </wa-callout>
          )}
          {customers !== undefined && (
            <Pagination
              page={customers.page}
              limit={customers.limit}
              total={customers.total}
              hasMore={customers.hasMore}
              onPageChange={(next) => navigateTo(query, next)}
            />
          )}
        </section>
      </QueryPanel>
    </div>
  );
}
