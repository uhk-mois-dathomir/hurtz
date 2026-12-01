import type { Branch } from '../api/types';
import { useT } from '../i18n/translate';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Weekly opening hours of a branch, one row per ISO weekday. */
export function BranchOpeningHours({ openingHours }: Pick<Branch, 'openingHours'>) {
  const tr = useT();
  if (openingHours === null) {
    return (
      <p className="muted">
        {tr('Opening hours are not published. Confirm your pick-up time with the branch.')}
      </p>
    );
  }
  return (
    <dl className="opening-hours">
      {WEEKDAYS.map((day, index) => {
        const periods = openingHours.filter((period) => period.dayOfWeek === index + 1);
        return (
          <div className="wa-split" key={day}>
            <dt>{tr(day)}</dt>
            <dd>
              {periods.length
                ? periods.map((period) => `${period.opensAt}–${period.closesAt}`).join(', ')
                : tr('Closed')}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
