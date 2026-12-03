import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { queryKeys } from '../../../shared/api/query-keys';
import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { getAdminCustomers } from '../api/admin.api';
import { AdminCreateCustomerForm } from './AdminCreateCustomerForm';

const PICKER_RESULT_LIMIT = 8;
const MIN_QUERY_LENGTH = 2;
const DEBOUNCE_MS = 250;

interface CustomerPickerProps {
  readonly onSelect: (userId: string) => void;
}

/**
 * Finds an existing customer by name, e-mail or phone, or creates a new branch
 * customer record without an online login.
 */
export function CustomerPicker({ onSelect }: CustomerPickerProps) {
  const tr = useT();
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    const trimmed = draft.trim();
    const timer = window.setTimeout(() => {
      setQuery((current) => {
        if (current !== trimmed) setPage(1);
        return trimmed;
      });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft]);

  const customersQuery = useQuery({
    queryKey: [queryKeys.adminCustomers, 'picker', query, page],
    queryFn: () => getAdminCustomers({ query, page, limit: PICKER_RESULT_LIMIT }),
    enabled: query.length >= MIN_QUERY_LENGTH,
  });

  const data = customersQuery.data;

  return (
    <div className="wa-stack wa-gap-m">
      <div className="wa-split wa-align-items-end wa-gap-m customer-picker-toolbar">
        <form
          className="search-inline"
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = draft.trim();
            setPage(1);
            setQuery(trimmed);
          }}
        >
          <label className="search-inline-field">
            {tr('Search customer')}
            <input
              maxLength={120}
              placeholder={tr('Name, e-mail or phone (min. 2 characters)')}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <button className="wa-brand wa-accent" type="submit">
            <wa-icon name="magnifying-glass"></wa-icon>
            <span>{tr('Find customer')}</span>
          </button>
        </form>

        <button
          className="wa-neutral wa-outlined"
          type="button"
          aria-expanded={isCreating}
          onClick={() => setIsCreating((open) => !open)}
        >
          <wa-icon name={isCreating ? 'xmark' : 'user-plus'}></wa-icon>
          <span>{tr(isCreating ? 'Close new customer' : 'New customer without account')}</span>
        </button>
      </div>

      {isCreating && (
        <div className="inline-panel">
          <AdminCreateCustomerForm
            onCreated={(created) => {
              setIsCreating(false);
              onSelect(created.userId);
            }}
            onSelectExisting={(existingId) => {
              setIsCreating(false);
              onSelect(existingId);
            }}
            onCancel={() => setIsCreating(false)}
          />
        </div>
      )}

      {draft.trim().length > 0 && draft.trim().length < MIN_QUERY_LENGTH && (
        <p className="muted">{tr('Type at least 2 characters to search.')}</p>
      )}

      {query.length >= MIN_QUERY_LENGTH && (
        <QueryPanel
          isPending={customersQuery.isPending}
          error={customersQuery.error}
          loadingLabel={tr('Loading customers…')}
        >
          {data?.items.length === 0 ? (
            <div className="wa-stack wa-gap-s">
              <p className="muted">{tr('No customer matches the search.')}</p>
              {!isCreating && (
                <button
                  className="wa-neutral wa-outlined wa-align-self-start"
                  type="button"
                  onClick={() => setIsCreating(true)}
                >
                  <wa-icon name="user-plus"></wa-icon>
                  <span>{tr('Create new customer')}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="wa-stack wa-gap-m">
              <ul className="task-list customer-picker-list">
                {data?.items.map((customer) => (
                  <li key={customer.userId} className="customer-picker-row">
                    <div className="customer-identity">
                      <div className="wa-cluster wa-gap-xs wa-align-items-center">
                        <strong>{customer.fullName}</strong>
                        <wa-tag
                          variant={customer.role === 'ADMIN' ? 'brand' : 'neutral'}
                          size="s"
                          pill
                        >
                          {tr(customer.role)}
                        </wa-tag>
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
                        {!customer.isActive && (
                          <wa-tag variant="danger" size="s" pill>
                            {tr('Deactivated')}
                          </wa-tag>
                        )}
                      </div>
                      <span className="customer-identity-meta" title={customer.email}>
                        {customer.email}
                      </span>
                      {customer.phone !== null && (
                        <span className="customer-identity-meta">{customer.phone}</span>
                      )}
                    </div>
                    <button
                      className="wa-neutral wa-outlined wa-size-s"
                      type="button"
                      disabled={!customer.isActive}
                      onClick={() => onSelect(customer.userId)}
                    >
                      {tr('Select')}
                    </button>
                  </li>
                ))}
              </ul>
              {data !== undefined && (data.hasMore || data.page > 1) && (
                <Pagination
                  page={data.page}
                  limit={data.limit}
                  total={data.total}
                  hasMore={data.hasMore}
                  onPageChange={setPage}
                />
              )}
            </div>
          )}
        </QueryPanel>
      )}
    </div>
  );
}
