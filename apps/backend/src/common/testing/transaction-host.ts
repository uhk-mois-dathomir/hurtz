import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { DataSource, EntityManager } from 'typeorm';

/** Use the library's real propagation/context with a unit test's database stub. */
export function createTestTransactionHost(
  source: object,
): TransactionHost<TransactionalAdapterTypeOrm> {
  const fallback = new EntityManager(new DataSource({ type: 'postgres' }));
  return new TransactionHost<TransactionalAdapterTypeOrm>({
    connectionName: undefined,
    enableTransactionProxy: false,
    defaultTxOptions: {},
    extraProviderTokens: [],
    getFallbackInstance: () => fallback,
    wrapWithTransaction: async (options, fn, setTx): Promise<unknown> => {
      if (!('transaction' in source) || typeof source.transaction !== 'function') {
        throw new Error('Unexpected transaction: provide a transaction stub in this test');
      }
      const run = (manager: EntityManager): Promise<unknown> => {
        setTx(manager);
        return fn();
      };
      return await Reflect.apply(
        source.transaction,
        source,
        source.transaction.length >= 2 ? [options.isolationLevel, run] : [run],
      );
    },
  });
}
