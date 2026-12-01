import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { DriverReadinessList } from '../../../shared/components/DriverReadinessList';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import type { DriverReadiness } from '../../customers/api/customers.api';

interface DriverCheckProps {
  readonly readinessQuery: UseQueryResult<DriverReadiness>;
  /** Where the profile page sends the customer back to, with the chosen car and dates. */
  readonly returnTo: string;
  readonly children: (isReady: boolean) => React.ReactNode;
}

/**
 * Checks the driver profile against the quoted rental before the booking is
 * confirmed, so a customer learns about a missing licence detail now rather
 * than at the counter. The licence itself is still inspected at hand-over.
 */
export function DriverCheck({ readinessQuery, returnTo, children }: DriverCheckProps) {
  const tr = useT();
  const readiness = readinessQuery.data;

  return (
    <section className="wa-stack wa-gap-s">
      <h2>{tr('Driver details')}</h2>
      <QueryPanel
        isPending={readinessQuery.isPending}
        error={readinessQuery.error}
        loadingLabel={tr('Checking your driver profile…')}
      >
        {readiness !== undefined && (
          <>
            <DriverReadinessList checks={readiness.checks} />
            {!readiness.isReady && (
              <wa-callout variant="warning">
                <wa-icon slot="icon" name="id-card"></wa-icon>
                <div className="wa-stack wa-gap-s wa-align-items-start">
                  <span>
                    {tr(
                      'Complete your driver profile before booking. Your car and dates stay selected.',
                    )}
                  </span>
                  <Link
                    className="wa-button wa-brand wa-outlined"
                    to={`/profile?redirect=${encodeURIComponent(returnTo)}`}
                  >
                    <wa-icon name="user-pen"></wa-icon>
                    <span>{tr('Complete details')}</span>
                  </Link>
                </div>
              </wa-callout>
            )}
            {children(readiness.isReady)}
          </>
        )}
      </QueryPanel>
    </section>
  );
}
