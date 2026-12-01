import { useT } from '../i18n/translate';

type ReadinessResult = 'OK' | 'MISSING' | 'INVALID';
type ReadinessCheck =
  'CONTACT' | 'AGE' | 'LICENCE_NUMBER' | 'LICENCE_CATEGORY_B' | 'LICENCE_VALIDITY';

const CHECK_LABELS: Readonly<Record<ReadinessCheck, string>> = {
  CONTACT: 'Contact phone',
  AGE: 'Required age (18+)',
  LICENCE_NUMBER: 'Driving licence number',
  LICENCE_CATEGORY_B: 'Category B entitlement',
  LICENCE_VALIDITY: 'Licence valid for the whole rental',
};

const RESULT_LABELS: Readonly<Record<ReadinessResult, string>> = {
  OK: 'In order',
  MISSING: 'Missing',
  INVALID: 'Does not meet the requirement',
};

interface DriverReadinessListProps {
  readonly checks: readonly { readonly check: ReadinessCheck; readonly result: ReadinessResult }[];
}

/** Server-evaluated profile checks; shared by the booking flow and the rental office. */
export function DriverReadinessList({ checks }: DriverReadinessListProps) {
  const tr = useT();
  return (
    <ul className="check-list">
      {checks.map(({ check, result }) => (
        <li key={check} className={result === 'OK' ? 'check-ok' : 'check-failed'}>
          <wa-icon name={result === 'OK' ? 'circle-check' : 'circle-exclamation'}></wa-icon>
          <span>{tr(CHECK_LABELS[check])}</span>
          <span className="muted">{tr(RESULT_LABELS[result])}</span>
        </li>
      ))}
    </ul>
  );
}
