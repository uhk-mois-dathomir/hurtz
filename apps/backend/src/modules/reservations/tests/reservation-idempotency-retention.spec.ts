import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DataSource } from 'typeorm';

import { ReservationIdempotency } from '../entities/reservation-idempotency.entity';
import { ReservationsRepository } from '../repositories/reservations.repository';

describe('reservation idempotency retention', () => {
  it('deletes only completed keys older than the cutoff in bounded batches', async () => {
    const events: string[] = [];
    let capturedLimit: number | undefined;
    let capturedCutoff: Date | undefined;
    const query = {
      select: () => query,
      where: (_sql: string, params: { cutoff: Date }) => {
        capturedCutoff = params.cutoff;
        events.push('cutoff');
        return query;
      },
      andWhere: (sql: string) => {
        assert.equal(sql, 'request.reservationId IS NOT NULL');
        events.push('completed');
        return query;
      },
      orderBy: () => query,
      addOrderBy: () => query,
      limit: (value: number) => { capturedLimit = value; return query; },
      getQuery: () => 'SELECT request.id FROM reservation_idempotency request WHERE ...',
      getParameters: () => ({ cutoff: capturedCutoff }),
    };
    const deleted = {
      where: (sql: string) => {
        assert.match(sql, /id IN \(SELECT request.id/);
        return deleted;
      },
      setParameters: () => deleted,
      execute: async () => ({ affected: 3 }),
    };
    const repository = {
      manager: {
        getRepository: (entity: unknown) => {
          assert.equal(entity, ReservationIdempotency);
          return {
            createQueryBuilder: (alias?: string) =>
              alias === 'request'
                ? query
                : { delete: () => deleted },
          };
        },
      },
    };
    const reservations = new ReservationsRepository(repository as never);
    const cutoff = new Date('2026-09-08T12:00:00Z');
    const removed = await reservations.deleteExpiredIdempotencyKeys(cutoff, 500);
    assert.equal(removed, 3);
    assert.equal(capturedCutoff, cutoff);
    assert.equal(capturedLimit, 500);
    assert.deepEqual(events, ['cutoff', 'completed']);
  });
});
