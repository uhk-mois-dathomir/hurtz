import type { FleetVehicleModel } from '../hooks/useFleetVehicle';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { Pagination } from '../../../shared/components/Pagination';
import { formatDateTime } from '../../../shared/utils/date';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { formatNumber } from '../../../shared/utils/money';

export function VehicleEventHistory({ model }: { readonly model: FleetVehicleModel }) {
  const { tr, historyQuery, setHistoryPage } = model;
  return (
    <wa-tab-panel name="events">
      <div className="wa-stack wa-gap-m">
        <QueryPanel
          isPending={historyQuery.isPending}
          error={historyQuery.error}
          loadingLabel={tr('Loading history…')}
        >
          {historyQuery.data?.items.length === 0 ? (
            <p className="muted">{tr('No events recorded.')}</p>
          ) : (
            <wa-scroller>
              <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
                <thead>
                  <tr>
                    <th>{tr('When')}</th>
                    <th>{tr('Event')}</th>
                    <th>{tr('Status')}</th>
                    <th>{tr('Odometer')}</th>
                    <th>{tr('Branch')}</th>
                  </tr>
                </thead>
                <tbody>
                  {historyQuery.data?.items.map((event) => (
                    <tr key={event.id}>
                      <td>{formatDateTime(event.createdAt)}</td>
                      <td>{tr(event.eventType)}</td>
                      <td>{event.status === null ? EMPTY_VALUE : tr(event.status)}</td>
                      <td>
                        {event.odometerKm === null
                          ? EMPTY_VALUE
                          : `${formatNumber(event.odometerKm)} km`}
                      </td>
                      <td>{event.branchName ?? EMPTY_VALUE}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </wa-scroller>
          )}
          {historyQuery.data !== undefined && (
            <Pagination
              page={historyQuery.data.page}
              limit={historyQuery.data.limit}
              total={historyQuery.data.total}
              hasMore={historyQuery.data.hasMore}
              onPageChange={setHistoryPage}
            />
          )}
        </QueryPanel>
      </div>
    </wa-tab-panel>
  );
}
