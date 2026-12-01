import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '../../../shared/api/query-keys';
import { getMyDriverReadiness } from '../../customers/api/customers.api';

/** The signed-in customer's profile checked against a quoted rental window. */
export function useDriverReadiness(
  period: { readonly startAt: string; readonly endAt: string } | undefined,
) {
  return useQuery({
    queryKey: [queryKeys.customerProfile, 'readiness', period?.startAt, period?.endAt],
    queryFn: () => getMyDriverReadiness(period ?? { startAt: '', endAt: '' }),
    enabled: period !== undefined,
  });
}
