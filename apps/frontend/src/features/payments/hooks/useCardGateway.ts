import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '../../../shared/api/query-keys';
import { getCardGateway } from '../api/payments.api';

/** The gateway is fixed by server configuration, so one answer lasts the whole session. */
export function useCardGateway() {
  return useQuery({
    queryKey: [queryKeys.cardGateway],
    queryFn: getCardGateway,
    staleTime: Infinity,
  });
}
