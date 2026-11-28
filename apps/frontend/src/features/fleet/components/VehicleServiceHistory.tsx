import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import type { FleetVehicleModel } from '../hooks/useFleetVehicle';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { Pagination } from '../../../shared/components/Pagination';
import { formatDateTime } from '../../../shared/utils/date';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { formatMoney, formatNumber } from '../../../shared/utils/money';
import { ServiceRecordForm } from './ServiceRecordForm';

export function VehicleServiceHistory({ model }: { readonly model: FleetVehicleModel }) {
  const { tr, serviceQuery, setServicePage, vehicleId, blocksQuery, queryClient } = model;
  return (
    <wa-tab-panel name="service">
      <div className="wa-stack wa-gap-m">
        <QueryPanel
          isPending={serviceQuery.isPending}
          error={serviceQuery.error}
          loadingLabel={tr('Loading service records…')}
        >
          {serviceQuery.data?.items.length === 0 ? (
            <p className="muted">{tr('No service records.')}</p>
          ) : (
            <wa-scroller>
              <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
                <thead>
                  <tr>
                    <th>{tr('Completed')}</th>
                    <th>{tr('Result')}</th>
                    <th>{tr('Provider')}</th>
                    <th>{tr('Odometer')}</th>
                    <th>{tr('Cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {serviceQuery.data?.items.map((record) => (
                    <tr key={record.id}>
                      <td>{formatDateTime(record.completedAt)}</td>
                      <td>{record.result}</td>
                      <td>{record.provider ?? EMPTY_VALUE}</td>
                      <td>{formatNumber(record.odometerKm)} km</td>
                      <td>{formatMoney(record.cost, record.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </wa-scroller>
          )}
          {serviceQuery.data !== undefined && (
            <Pagination
              page={serviceQuery.data.page}
              limit={serviceQuery.data.limit}
              total={serviceQuery.data.total}
              hasMore={serviceQuery.data.hasMore}
              onPageChange={setServicePage}
            />
          )}
        </QueryPanel>
        <ServiceRecordForm
          vehicleId={vehicleId}
          blocks={blocksQuery.data ?? []}
          onSaved={async () => {
            await invalidateRentalData(queryClient);
          }}
        />
      </div>
    </wa-tab-panel>
  );
}
