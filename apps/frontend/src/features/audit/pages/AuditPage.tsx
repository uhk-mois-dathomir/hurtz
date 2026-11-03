import { useT } from '../../../shared/i18n/translate';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { getAuditLogs, type AuditLogFilters } from '../api/audit.api';
import { PageHeader } from '../../../shared/components/PageHeader';

const PAGE_SIZE = 50;

export function AuditPage() {
  const tr = useT();
  const [filters, setFilters] = useState<AuditLogFilters>({ page: 1, limit: PAGE_SIZE });
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const [source, setSource] = useState('');

  const logsQuery = useQuery({
    queryKey: ['audit-logs', filters],
    queryFn: () => getAuditLogs(filters),
  });

  return (
    <div className="wa-stack wa-gap-xl">
      <PageHeader
        title={tr('Audit trail')}
        description={tr(
          'Every write records its actor and source. MCP entries come from an external AI assistant, REST from this application.',
        )}
      />

      <wa-card>
        <form
          className="filter-form"
          onSubmit={(event) => {
            event.preventDefault();
            setFilters({
              page: 1,
              limit: PAGE_SIZE,
              action: action === '' ? undefined : action,
              entityType: entityType === '' ? undefined : entityType,
              source: source === 'REST' || source === 'MCP' ? source : undefined,
            });
          }}
        >
          <div className="filter-grid">
            <label>
              {tr('Action')}{' '}
              <input
                maxLength={80}
                placeholder="create_reservation"
                value={action}
                onChange={(event) => setAction(event.target.value)}
              />
            </label>
            <label>
              {tr('Entity type')}{' '}
              <input
                maxLength={80}
                placeholder="reservation"
                value={entityType}
                onChange={(event) => setEntityType(event.target.value)}
              />
            </label>
            <label>
              {tr('Source')}{' '}
              <select value={source} onChange={(event) => setSource(event.target.value)}>
                <option value="">{tr('All')}</option>
                <option value="REST">REST</option>
                <option value="MCP">MCP</option>
              </select>
            </label>
          </div>
          <button className="wa-brand wa-filled" type="submit">
            <wa-icon name="filter"></wa-icon>
            <span>{tr('Apply filters')}</span>
          </button>
        </form>
      </wa-card>

      <QueryPanel
        isPending={logsQuery.isPending}
        error={logsQuery.error}
        loadingLabel={tr('Loading audit trail…')}
      >
        {logsQuery.data?.items.length === 0 ? (
          <wa-callout variant="neutral">
            <wa-icon slot="icon" name="filter-circle-xmark"></wa-icon>
            {tr('No audit entries match these filters.')}
          </wa-callout>
        ) : (
          <section className="wa-stack wa-gap-m">
            <wa-scroller>
              <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
                <thead>
                  <tr>
                    <th>{tr('When')}</th>
                    <th>{tr('Source')}</th>
                    <th>{tr('Action')}</th>
                    <th>{tr('Entity')}</th>
                    <th>{tr('Actor')}</th>
                  </tr>
                </thead>
                <tbody>
                  {logsQuery.data?.items.map((log) => (
                    <tr key={log.id}>
                      <td>{formatDateTime(log.createdAt)}</td>
                      <td>
                        <wa-tag
                          variant={log.source === 'MCP' ? 'brand' : 'neutral'}
                          appearance="filled"
                          size="s"
                          pill
                        >
                          {log.source}
                        </wa-tag>
                      </td>
                      <td>{log.action}</td>
                      <td>
                        {log.entityType}
                        <span className="cell-sub">{log.entityId ?? EMPTY_VALUE}</span>
                      </td>
                      <td className="muted">{log.actorUserId}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </wa-scroller>
            {logsQuery.data !== undefined && (
              <Pagination
                page={logsQuery.data.page}
                limit={logsQuery.data.limit}
                total={logsQuery.data.total}
                hasMore={logsQuery.data.hasMore}
                onPageChange={(page) => setFilters((current) => ({ ...current, page }))}
              />
            )}
          </section>
        )}
      </QueryPanel>
    </div>
  );
}
