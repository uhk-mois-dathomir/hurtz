import { queryKeys } from '../../../shared/api/query-keys';
import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useT } from '../../../shared/i18n/translate';
import { Pagination } from '../../../shared/components/Pagination';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { formatDateTime } from '../../../shared/utils/date';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { getAuditLogs, getAuditOptions, type AuditLogFilters } from '../api/audit.api';
import { PageHeader } from '../../../shared/components/PageHeader';

const schema = z
  .object({
    action: z.string().max(80),
    entityType: z.string().max(80),
    source: z.enum(['', 'REST', 'MCP']),
    actorUserId: z.union([z.literal(''), z.uuid()]),
    entityId: z.union([z.literal(''), z.uuid()]),
    createdFrom: z.string(),
    createdTo: z.string(),
  })
  .refine(
    (value) => !value.createdFrom || !value.createdTo || value.createdFrom <= value.createdTo,
    { path: ['createdTo'], message: 'End must not be before start' },
  );
type FilterForm = z.infer<typeof schema>;
const empty: FilterForm = {
  action: '',
  entityType: '',
  source: '',
  actorUserId: '',
  entityId: '',
  createdFrom: '',
  createdTo: '',
};
const actionLabels: Readonly<Record<string, string>> = {
  report_after_hours_return: 'Reported key drop',
  create_reservation: 'Reservation created',
  cancel_reservation: 'Reservation cancelled',
  change_reservation: 'Reservation dates changed',
  pickup_reservation: 'Vehicle picked up',
  return_reservation: 'Vehicle returned',
  mark_reservation_no_show: 'Reservation marked as no-show',
  create_vehicle_maintenance: 'Maintenance planned',
  delete_vehicle_maintenance: 'Maintenance block removed',
  update_fleet_vehicle: 'Vehicle updated',
  create_vehicle_block: 'Maintenance planned',
  delete_vehicle_block: 'Maintenance block removed',
  record_completed_vehicle_service: 'Service completed',
  replace_vehicle_images: 'Vehicle photos updated',
  create_payment: 'Payment created',
  update_payment_status: 'Payment status updated',
  void_refund: 'Refund voided',
  refund_payment: 'Payment refunded',
  update_customer_profile: 'Driver profile updated',
  create_branch: 'Branch created',
  update_branch: 'Branch updated',
};
export function AuditPage() {
  const tr = useT();
  const [filters, setFilters] = useState<AuditLogFilters>({ page: 1, limit: 50 });
  const [expanded, setExpanded] = useState<string>();
  const form = useForm<FilterForm>({ resolver: zodResolver(schema), defaultValues: empty });
  const options = useQuery({ queryKey: [queryKeys.auditOptions], queryFn: getAuditOptions });
  const logs = useQuery({
    queryKey: [queryKeys.auditLogs, filters],
    queryFn: () => getAuditLogs(filters),
  });
  const labelAction = (action: string) => tr(actionLabels[action] ?? action);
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
          noValidate
          className="filter-form"
          onSubmit={(event) => {
            void form.handleSubmit((value) => {
              setFilters({
                page: 1,
                limit: 50,
                action: value.action || undefined,
                entityType: value.entityType || undefined,
                source: value.source || undefined,
                actorUserId: value.actorUserId || undefined,
                entityId: value.entityId || undefined,
                createdFrom: value.createdFrom
                  ? new Date(value.createdFrom).toISOString()
                  : undefined,
                createdTo: value.createdTo ? new Date(value.createdTo).toISOString() : undefined,
              });
              setExpanded(undefined);
            })(event);
          }}
        >
          <div className="filter-grid">
            <label>
              {tr('Action')}
              <select {...form.register('action')}>
                <option value="">{tr('All')}</option>
                {options.data?.actions.map((action) => (
                  <option key={action} value={action}>
                    {labelAction(action)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {tr('Entity type')}
              <select {...form.register('entityType')}>
                <option value="">{tr('All')}</option>
                {options.data?.entityTypes.map((type) => (
                  <option key={type} value={type}>
                    {tr(type)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {tr('Source')}
              <select {...form.register('source')}>
                <option value="">{tr('All')}</option>
                <option value="REST">REST</option>
                <option value="MCP">MCP</option>
              </select>
            </label>
            <label>
              {tr('Actor ID')}
              <input {...form.register('actorUserId')} />
              <span className="field-error">
                {tr(form.formState.errors.actorUserId ? 'Enter a valid UUID' : '')}
              </span>
            </label>
            <label>
              {tr('Entity ID')}
              <input {...form.register('entityId')} />
              <span className="field-error">
                {tr(form.formState.errors.entityId ? 'Enter a valid UUID' : '')}
              </span>
            </label>
            <label>
              {tr('From')}
              <input type="datetime-local" {...form.register('createdFrom')} />
            </label>
            <label>
              {tr('To')}
              <input type="datetime-local" {...form.register('createdTo')} />
              <span className="field-error">
                {tr(form.formState.errors.createdTo?.message ?? '')}
              </span>
            </label>
          </div>
          <div className="wa-cluster wa-gap-s">
            <button className="wa-brand wa-accent" type="submit">
              {tr('Apply filters')}
            </button>
            <button
              className="wa-neutral wa-outlined"
              type="button"
              onClick={() => {
                form.reset(empty);
                setFilters({ page: 1, limit: 50 });
              }}
            >
              {tr('Reset filters')}
            </button>
          </div>
          {options.isError && (
            <p role="status" className="muted">
              {tr('Filter options could not be loaded.')}{' '}
              <button type="button" className="wa-plain" onClick={() => void options.refetch()}>
                {tr('Try again')}
              </button>
            </p>
          )}
        </form>
      </wa-card>
      <QueryPanel
        isPending={logs.isPending}
        error={logs.error}
        loadingLabel={tr('Loading audit trail…')}
        onRetry={() => void logs.refetch()}
      >
        {logs.data?.items.length === 0 ? (
          <wa-callout>{tr('No audit entries match these filters.')}</wa-callout>
        ) : (
          <wa-scroller>
            <table className="data-table wa-zebra-rows wa-hover-rows">
              <thead>
                <tr>
                  <th>{tr('When')}</th>
                  <th>{tr('Source')}</th>
                  <th>{tr('Action')}</th>
                  <th>{tr('Entity')}</th>
                  <th>{tr('Actor')}</th>
                  <th>{tr('Details')}</th>
                </tr>
              </thead>
              <tbody>
                {logs.data?.items.map((log) => (
                  <Fragment key={log.id}>
                    <tr>
                      <td>{formatDateTime(log.createdAt)}</td>
                      <td>
                        <wa-tag variant={log.source === 'MCP' ? 'brand' : 'neutral'} size="s">
                          {log.source}
                        </wa-tag>
                      </td>
                      <td>{labelAction(log.action)}</td>
                      <td>
                        {tr(log.entityType)}
                        <span className="cell-sub">{log.entityId ?? EMPTY_VALUE}</span>
                      </td>
                      <td>
                        {log.actorName ?? log.actorEmail ?? tr('Unknown user')}
                        <span className="cell-sub">{log.actorEmail ?? log.actorUserId}</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="wa-neutral wa-outlined wa-size-s"
                          aria-expanded={expanded === log.id}
                          aria-controls={`audit-${log.id}`}
                          onClick={() => setExpanded(expanded === log.id ? undefined : log.id)}
                        >
                          {tr(expanded === log.id ? 'Close' : 'Details')}
                        </button>
                      </td>
                    </tr>
                    {expanded === log.id && (
                      <tr id={`audit-${log.id}`}>
                        <td colSpan={6}>
                          <dl className="spec-grid">
                            <div>
                              <dt>{tr('Action')}</dt>
                              <dd>{log.action}</dd>
                            </div>
                            <div>
                              <dt>{tr('Actor ID')}</dt>
                              <dd className="wrap-anywhere">{log.actorUserId}</dd>
                            </div>
                          </dl>
                          <pre className="audit-metadata">
                            {JSON.stringify(log.metadata ?? {}, null, 2)}
                          </pre>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </wa-scroller>
        )}
        {logs.data && (
          <Pagination
            {...logs.data}
            onPageChange={(page) => setFilters((current) => ({ ...current, page }))}
          />
        )}
      </QueryPanel>
    </div>
  );
}
