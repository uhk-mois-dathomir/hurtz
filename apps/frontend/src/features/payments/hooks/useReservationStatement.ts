import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '../../../shared/api/query-keys';
import { getReservationStatement } from '../api/payments.api';

/** The server-side settlement of one reservation, shared by customer and admin views. */
export function useReservationStatement(reservationId: string) {
  return useQuery({
    queryKey: [queryKeys.reservationStatement, reservationId],
    queryFn: () => getReservationStatement(reservationId),
    enabled: reservationId !== '',
  });
}
