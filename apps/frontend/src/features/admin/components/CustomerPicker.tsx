import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { queryKeys } from '../../../shared/api/query-keys';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { getAdminCustomers } from '../api/admin.api';

const PICKER_RESULT_LIMIT = 10;
const MIN_QUERY_LENGTH = 2;

interface CustomerPickerProps {
  readonly onSelect: (userId: string) => void;
}

/** Finds an existing customer account by name or e-mail; accounts are never created here. */
export function CustomerPicker({ onSelect }: CustomerPickerProps) {
  const tr = useT();
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const customersQuery = useQuery({
    queryKey: [queryKeys.adminCustomers, 'picker', query],
    queryFn: () => getAdminCustomers({ query, limit: PICKER_RESULT_LIMIT }),
    enabled: query.length >= MIN_QUERY_LENGTH,
  });

  return (
    <div className="wa-stack wa-gap-m">
      <form
        className="wa-cluster wa-gap-s wa-align-items-end"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(draft.trim());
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
          <span>{tr('Find customer')}</span>
        </button>
      </form>
      {query.length >= MIN_QUERY_LENGTH && (
        <QueryPanel
          isPending={customersQuery.isPending}
          error={customersQuery.error}
          loadingLabel={tr('Loading customers…')}
        >
          {customersQuery.data?.items.length === 0 ? (
            <p className="muted">{tr('No customer matches the search.')}</p>
          ) : (
            <ul className="task-list">
              {customersQuery.data?.items.map((customer) => (
                <li key={customer.userId} className="wa-split">
                  <span>
                    <strong>{customer.fullName}</strong>
                    <span className="cell-sub">{customer.email}</span>
                  </span>
                  <button
                    className="wa-neutral wa-outlined"
                    type="button"
                    disabled={!customer.isActive}
                    onClick={() => onSelect(customer.userId)}
                  >
                    {tr('Select')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </QueryPanel>
      )}
    </div>
  );
}
