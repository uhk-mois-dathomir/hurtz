import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { calculateReturnCharges } from '../domain/return-charges';
const endAt = new Date('2026-11-01T10:00:00Z');
const base = {
  includedKmSnapshot: 300,
  extraKmRateSnapshot: 5.25,
  lateReturnHourlyRateSnapshot: 200,
  pickupOdometerKm: 1000,
  returnOdometerKm: 1350,
  endAt,
  returnAt: new Date('2026-11-01T11:00:01Z'),
};
describe('automatic return charges', () => {
  it('uses the agreed kilometre pool and started hours with decimal-safe money', () => {
    const charges = calculateReturnCharges(base);
    assert.deepEqual(
      charges.map((c) => [c.source, c.amount]),
      [
        ['RETURN_MILEAGE', 262.5],
        ['RETURN_LATE', 400],
      ],
    );
  });
  it('does not charge within mileage and exactly at the deadline', () => {
    assert.deepEqual(
      calculateReturnCharges({ ...base, returnOdometerKm: 1300, returnAt: endAt }),
      [],
    );
  });
  it('charges one hour even for a one millisecond delay', () => {
    assert.equal(
      calculateReturnCharges({
        ...base,
        includedKmSnapshot: null,
        returnAt: new Date(endAt.getTime() + 1),
      })[0]?.amount,
      200,
    );
  });
  it('supports unlimited mileage and disabled late fees', () => {
    assert.deepEqual(
      calculateReturnCharges({
        ...base,
        includedKmSnapshot: null,
        lateReturnHourlyRateSnapshot: 0,
      }),
      [],
    );
  });
  it('allows a zero kilometre allowance and does not charge early returns', () => {
    const charges = calculateReturnCharges({
      ...base,
      includedKmSnapshot: 0,
      returnAt: new Date(endAt.getTime() - 1),
    });
    assert.equal(charges.length, 1);
    assert.equal(charges[0]?.amount, 1837.5);
  });
  it('rejects amounts that cannot fit into the financial ledger', () => {
    assert.throws(
      () => calculateReturnCharges({ ...base, extraKmRateSnapshot: 99999999.99 }),
      BadRequestException,
    );
  });
});
