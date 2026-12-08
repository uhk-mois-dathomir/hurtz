import { useT } from '../../../shared/i18n/translate';
import { formatDateTime } from '../../../shared/utils/date';
import type { HandoverReport } from '../api/reservations.api';
import { INSPECTION_ITEMS, INSPECTION_LABELS } from '../schemas/inspection-items';

const STAGE_TITLES: Readonly<Record<HandoverReport['stage'], string>> = {
  PICKUP: 'Customer report at pick-up',
  RETURN: 'Customer report at return',
};

interface HandoverReportSummaryProps {
  readonly report: HandoverReport;
  /** Staff reading for the same hand-over; a different customer reading is pointed out. */
  readonly staffOdometerKm?: number | null;
}

/** Read-only view of one customer hand-over report, shared by the customer and staff pages. */
export function HandoverReportSummary({ report, staffOdometerKm }: HandoverReportSummaryProps) {
  const tr = useT();
  const hasDifferentReading =
    staffOdometerKm !== undefined &&
    staffOdometerKm !== null &&
    staffOdometerKm !== report.odometerKm;

  return (
    <wa-card appearance="filled">
      <div className="wa-stack wa-gap-s">
        <div className="wa-split">
          <strong>{tr(STAGE_TITLES[report.stage])}</strong>
          <span className="muted">{formatDateTime(report.createdAt)}</span>
        </div>
        <dl className="spec-grid">
          <div>
            <dt className="muted">{tr('Odometer (km)')}</dt>
            <dd>{report.odometerKm} km</dd>
          </div>
          {report.fuelPercent !== null && (
            <div>
              <dt className="muted">{tr('Fuel or charge level')}</dt>
              <dd>{report.fuelPercent} %</dd>
            </div>
          )}
        </dl>
        {hasDifferentReading && (
          <wa-callout variant="warning" size="s">
            <wa-icon slot="icon" name="triangle-exclamation"></wa-icon>
            {tr('The reading differs from the staff record')}: {staffOdometerKm} km
          </wa-callout>
        )}
        <ul className="handover-report-checklist">
          {INSPECTION_ITEMS.map((item) => {
            const isConfirmed = report.checklist.includes(item);
            return (
              <li key={item} className="wa-cluster wa-gap-xs">
                <wa-icon
                  name={isConfirmed ? 'circle-check' : 'circle-xmark'}
                  label={tr(isConfirmed ? 'In order' : 'Problem reported')}
                ></wa-icon>
                <span>{tr(INSPECTION_LABELS[item])}</span>
              </li>
            );
          })}
        </ul>
        {report.conditionNotes !== null && (
          <p className="handover-report-notes">
            <strong>{tr('Condition notes')}:</strong> {report.conditionNotes}
          </p>
        )}
      </div>
    </wa-card>
  );
}
