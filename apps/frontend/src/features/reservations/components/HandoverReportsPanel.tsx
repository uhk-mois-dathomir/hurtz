import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '../../../shared/api/query-keys';
import type { Reservation } from '../../../shared/api/types';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { getHandoverReports } from '../api/reservations.api';
import { HandoverReportForm } from './HandoverReportForm';
import { HandoverReportSummary } from './HandoverReportSummary';

/**
 * The customer's side of both hand-overs: reports already sent and a form for
 * every stage the server still accepts. Nothing is shown before the car is collected.
 */
export function HandoverReportsPanel({ reservation }: { readonly reservation: Reservation }) {
  const tr = useT();
  const reportsQuery = useQuery({
    queryKey: [queryKeys.handoverReports, reservation.id],
    queryFn: () => getHandoverReports(reservation.id),
    enabled: reservation.pickupAt !== null,
  });
  if (reservation.pickupAt === null) return null;

  return (
    <section className="wa-stack wa-gap-m">
      <h3>{tr('Vehicle hand-over reports')}</h3>
      <QueryPanel
        isPending={reportsQuery.isPending}
        error={reportsQuery.error}
        loadingLabel={tr('Loading hand-over reports…')}
      >
        {reportsQuery.data !== undefined && (
          <>
            {reportsQuery.data.reports.length === 0 &&
              reportsQuery.data.openStages.length === 0 && (
                <p className="muted">{tr('No hand-over report was sent for this rental.')}</p>
              )}
            {reportsQuery.data.reports.map((report) => (
              <HandoverReportSummary key={report.id} report={report} />
            ))}
            {reportsQuery.data.openStages.map((stage) => (
              <HandoverReportForm
                key={stage}
                reservationId={reservation.id}
                stage={stage}
                odometerHint={reservation.pickupOdometerKm}
                isElectric={reservation.vehicle.fuelType === 'ELECTRIC'}
              />
            ))}
          </>
        )}
      </QueryPanel>
    </section>
  );
}
