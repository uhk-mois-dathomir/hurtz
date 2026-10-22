import { useT } from '../../../shared/i18n/translate';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';
import { getAuditLogs, type AuditLogFilters } from '../api/audit.api';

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
    <div className="stack-lg">
      <section className="admin-heading">
        <div>
          <p className="eyebrow">{tr('Admin · Audit')}</p>
          <h1>{tr('Audit trail')}</h1>
          <p className="muted">
            {tr(
              'Every write records its actor and source. `MCP` entries come from an external AI assistant, `REST` from this application.',
            )}{' '}
          </p>
        </div>
      </section>

      <form
        className="admin-filter-card"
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
        <button className="button button-primary" type="submit">
          {tr('Apply filters')}
        </button>
      </form>

      <QueryPanel
        isPending={logsQuery.isPending}
        error={logsQuery.error}
        loadingLabel={tr('Loading audit trail…')}
      >
        {logsQuery.data?.items.length === 0 ? (
          <div className="panel">{tr('No audit entries match these filters.')}</div>
        ) : (
          <section className="table-card stack-md">
            <table className="fleet-table">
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
                      <span className="pill">{log.source}</span>
                    </td>
                    <td>{log.action}</td>
                    <td>
                      {log.entityType}
                      <br />
                      <span className="muted">{log.entityId ?? '—'}</span>
                    </td>
                    <td className="muted">{log.actorUserId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
