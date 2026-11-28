import { localizeBranchInstructions } from '../../../shared/i18n/branch-instructions';
import type { Branch, Reservation } from '../../../shared/api/types';
import { useT } from '../../../shared/i18n/translate';
import { formatDateTime } from '../../../shared/utils/date';

export function ReturnInstructions({ branch }: { readonly branch: Branch }) {
  const tr = useT();
  if (!branch.afterHoursReturnInstructions) return null;
  return (
    <wa-callout variant="neutral">
      <div className="wa-stack wa-gap-s">
        <strong>
          {tr('After-hours return')} · {branch.name}
        </strong>
        <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {localizeBranchInstructions(branch.afterHoursReturnInstructions)}
        </p>
        <p className="muted">
          {tr(
            'Pick-up still requires the branch to be open. Staff must inspect the vehicle before completing the rental.',
          )}
        </p>
      </div>
    </wa-callout>
  );
}
export function DropoffReport({ reservation }: { readonly reservation: Reservation }) {
  const tr = useT();
  if (!reservation.afterHoursReturnReportedAt) return null;
  return (
    <wa-callout variant={reservation.returnAt ? 'success' : 'warning'}>
      <div className="wa-stack wa-gap-s">
        <strong>
          {tr(
            reservation.returnAt ? 'Reported key drop' : 'Drop-off reported · awaiting inspection',
          )}
        </strong>
        <p>{formatDateTime(reservation.afterHoursReturnReportedAt)}</p>
        {reservation.afterHoursReturnNotes && (
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {reservation.afterHoursReturnNotes}
          </p>
        )}
        <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {localizeBranchInstructions(reservation.afterHoursReturnInstructionsSnapshot)}
        </p>
      </div>
    </wa-callout>
  );
}
