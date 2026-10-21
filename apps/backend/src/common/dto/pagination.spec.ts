import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { loadPage } from './paginated-response.dto';
import { OptionalTotalQueryDto } from './optional-total-query.dto';

describe('optional exact counts', () => {
  const forbiddenCount = async (): Promise<number> => {
    throw new Error('Count must not execute');
  };
  it('uses an extra row for navigation without issuing COUNT', async () => {
    assert.deepEqual(await loadPage(async () => [3, 4, 5], forbiddenCount, 2, 2, false), {
      items: [3, 4],
      page: 2,
      limit: 2,
      total: null,
      hasMore: true,
    });
    assert.deepEqual(await loadPage(async () => [5], forbiddenCount, 3, 2, false), {
      items: [5],
      page: 3,
      limit: 2,
      total: null,
      hasMore: false,
    });
  });
  it('infers totals from partial nonempty pages and the first empty page', async () => {
    assert.equal((await loadPage(async () => [3], forbiddenCount, 2, 2)).total, 3);
    assert.equal((await loadPage(async () => [], forbiddenCount, 1, 2)).total, 0);
  });
  it('counts empty pages beyond the end instead of inventing an offset-based total', async () => {
    assert.equal(
      (
        await loadPage(
          async () => [],
          async () => 3,
          50,
          2,
        )
      ).total,
      3,
    );
  });
  it('accepts only actual boolean query values', async () => {
    for (const value of ['false', 'true', false, true]) {
      assert.deepEqual(
        await validate(plainToInstance(OptionalTotalQueryDto, { includeTotal: value })),
        [],
      );
    }
    for (const value of ['0', 'anything', 1])
      assert.ok(
        (await validate(plainToInstance(OptionalTotalQueryDto, { includeTotal: value }))).length >
          0,
      );
  });
});
