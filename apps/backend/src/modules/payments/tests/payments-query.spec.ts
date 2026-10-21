import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PaymentsQueryDto } from '../dto/payments-query.dto';

describe('payment pagination validation', () => {
  it('rejects out-of-range pagination before querying the database', async () => {
    for (const query of [{ page: '10001' }, { page: '1.5' }, { page: '0' }, { limit: '101' }]) {
      assert.ok((await validate(plainToInstance(PaymentsQueryDto, query))).length > 0);
    }
    assert.deepEqual(
      await validate(plainToInstance(PaymentsQueryDto, { page: '2', limit: '1' })),
      [],
    );
  });
});
