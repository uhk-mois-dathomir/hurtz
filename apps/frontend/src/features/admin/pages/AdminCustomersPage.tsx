import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { queryKeys } from '../../../shared/api/query-keys';
import { PageHeader } from '../../../shared/components/PageHeader';
import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { getAdminCustomers } from '../api/admin.api';
import { AdminCreateCustomerForm } from '../components/AdminCreateCustomerForm';

const CUSTOMERS_PAGE_SIZE = 25;
const pageSchema = z.coerce.number().int().min(1);

/** A lightweight customer directory for the rental office, not a CRM. */
export function AdminCustomersPage() {
  const tr = useT();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('query') ?? '';
  const page = pageSchema.safeParse(searchParams.get('page')).data ?? 1;
  const [draft, setDraft] = useState(query);
  const [isCreating, setIsCreating] = useState(false);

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
        <div className="wa-cluster wa-gap-s">
          <button
            className="wa-neutral wa-outlined"
            type="button"
            aria-expanded={isCreating}
            onClick={() => setIsCreating((open) => !open)}
          >
            <wa-icon name={isCreating ? 'xmark' : 'user-plus'}></wa-icon>
            <span>{tr(isCreating ? 'Close form' : 'New customer')}</span>
          </button>
          <Link className="wa-button wa-brand wa-accent" to="/admin/reservations/new">
            <wa-icon name="calendar-plus"></wa-icon>
            <span>{tr('New reservation')}</span>
          </Link>
        </div>
      </PageHeader>

      {isCreating && (
        <wa-card>
          <h2 slot="header">{tr('New customer without online account')}</h2>
          <AdminCreateCustomerForm
            onCreated={(created) => {
              setIsCreating(false);
              void navigate(`/admin/customers/${created.userId}`);
            }}
            onSelectExisting={(existingId) => {
              setIsCreating(false);
              void navigate(`/admin/customers/${existingId}`);
            }}
            onCancel={() => setIsCreating(false)}
          />
        </wa-card>
      )}

      <wa-card>
        <form
          className="search-inline"
          onSubmit={(event) => {
            event.preventDefault();
            navigateTo(draft.trim(), 1);
          }}
        >
          <label className="search-inline-field">
            {tr('Search')}
            <input
              maxLength={120}
              placeholder={tr('Name, e-mail or phone')}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <button className="wa-brand wa-accent" type="submit">
            <wa-icon name="magnifying-glass"></wa-icon>
            <span>{tr('Search')}</span>
          </button>
          {query !== '' && (
            <button
              className="wa-neutral wa-outlined"
              type="button"
              onClick={() => {
                setDraft('');
                navigateTo('', 1);
              }}
            >
              {tr('Clear')}
            </button>
          )}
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
                  <th className="col-customer">{tr('Customer')}</th>
                  <th>{tr('Role')}</th>
                  <th>{tr('Account type')}</th>
                  <th>{tr('Phone')}</th>
                  <th>{tr('Reservations')}</th>
                  <th>{tr('Unpaid')}</th>
                  <th>{tr('Driver profile')}</th>
                  <th className="col-actions">{tr('Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {customers?.items.map((customer) => (
                  <tr key={customer.userId}>
                    <td className="col-customer">
                      <Link className="cell-primary" to={`/admin/customers/${customer.userId}`}>
                        <strong>{customer.fullName}</strong>
                      </Link>
                      <span className="cell-sub cell-email" title={customer.email}>
                        {customer.email}
                      </span>
                    </td>
                    <td>
                      <wa-tag
                        variant={customer.role === 'ADMIN' ? 'brand' : 'neutral'}
                        size="s"
                        pill
                      >
                        {tr(customer.role)}
                      </wa-tag>
                    </td>
                    <td>
                      <wa-tag
                        variant={customer.accountStatus === 'ENABLED' ? 'neutral' : 'brand'}
                        size="s"
                        pill
                      >
                        {tr(
                          customer.accountStatus === 'ENABLED'
                            ? 'Online account'
                            : 'Offline customer',
                        )}
                      </wa-tag>
                    </td>
                    <td className="cell-nowrap">{customer.phone ?? EMPTY_VALUE}</td>
                    <td>
                      {customer.reservationCount === 0 ? (
                        <span className="muted">0</span>
                      ) : (
                        customer.reservationCount
                      )}
                    </td>
                    <td>
                      {customer.reservationCount === 0 ? (
                        <span className="muted">{EMPTY_VALUE}</span>
                      ) : customer.unpaidCount === 0 ? (
                        <wa-tag variant="success" size="s" pill>
                          {tr('Settled')}
                        </wa-tag>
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
                    <td className="col-actions">
                      <div className="table-actions">
                        <Link
                          className="wa-button wa-neutral wa-outlined wa-size-s"
                          to={`/admin/customers/${customer.userId}`}
                        >
                          {tr('Open')}
                        </Link>
                      </div>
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
