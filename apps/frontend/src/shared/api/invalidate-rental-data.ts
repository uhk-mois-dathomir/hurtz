import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from './query-keys';

/** Cross-domain writes can change availability, workload, statements and the audit trail. */
export async function invalidateRentalData(client: QueryClient): Promise<void> {
  await Promise.all(
    Object.values(queryKeys)
      .filter((key) => !['auth-user', 'weather', 'connected-apps', 'card-gateway'].includes(key))
      .map((key) => client.invalidateQueries({ queryKey: [key] })),
  );
}
