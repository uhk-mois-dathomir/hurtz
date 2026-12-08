import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '../../../shared/api/query-keys';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { getAdminHandoverReports, HandoverReportSummary } from '../../reservations';

interface CustomerHandoverReportsProps {
  readonly reservationId: string;
  readonly pickupOdometerKm: number | null;
  readonly returnOdometerKm: number | null;
}

/** What the customer recorded at pick-up and return, next to the staff readings. */
export function CustomerHandoverReports({
  reservationId,
  pickupOdometerKm,
  returnOdometerKm,
}: CustomerHandoverReportsProps) {
  const tr = useT();
  const reportsQuery = useQuery({
    queryKey: [queryKeys.handoverReports, 'admin', reservationId],
    queryFn: () => getAdminHandoverReports(reservationId),
  });

  return (
    <wa-card>
      <h2 slot="header">{tr('Customer hand-over reports')}</h2>
      <QueryPanel
        isPending={reportsQuery.isPending}
        error={reportsQuery.error}
        loadingLabel={tr('Loading hand-over reports…')}
      >
        {reportsQuery.data?.reports.length === 0 ? (
          <p className="muted">{tr('The customer has not sent a hand-over report.')}</p>
        ) : (
          <div className="wa-stack wa-gap-m">
            {reportsQuery.data?.reports.map((report) => (
              <HandoverReportSummary
                key={report.id}
                report={report}
                staffOdometerKm={report.stage === 'PICKUP' ? pickupOdometerKm : returnOdometerKm}
              />
            ))}
          </div>
        )}
      </QueryPanel>
    </wa-card>
  );
}
