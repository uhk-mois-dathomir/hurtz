import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { calculateReservationBalance } from '../domain/reservation-balance';
import { ReservationStatus } from '../entities/reservation.entity';

describe('reservation balance', () => {
  it('distinguishes unpaid, partially paid and paid bookings in whole cents', () => {
    const balance = (paidCents: number) =>
      calculateReservationBalance({
        status: ReservationStatus.CONFIRMED,
        totalPrice: 4500.1,
        paidCents,
      });
    assert.equal(balance(0).paymentStatus, 'UNPAID');
    assert.equal(balance(100).paymentStatus, 'PARTIALLY_PAID');
    assert.equal(balance(100).remainingAmount, 4499.1);
    assert.equal(balance(450_010).paymentStatus, 'PAID');
    assert.equal(balance(450_010).remainingAmount, 0);
  });

  it('turns money held above a shortened price into an overpayment', () => {
    const balance = calculateReservationBalance({
      status: ReservationStatus.CONFIRMED,
      totalPrice: 4500,
      paidCents: 600_000,
    });
    assert.equal(balance.paymentStatus, 'OVERPAID');
    assert.equal(balance.overpaidAmount, 1500);
    assert.equal(balance.remainingAmount, 0);
  });

  it('owes no rent for cancelled or missed bookings', () => {
    for (const status of [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW]) {
      const unpaid = calculateReservationBalance({ status, totalPrice: 4500, paidCents: 0 });
      assert.equal(unpaid.paymentStatus, 'NOTHING_DUE');
      assert.equal(unpaid.amountDue, 0);
      const paid = calculateReservationBalance({ status, totalPrice: 4500, paidCents: 450_000 });
      assert.equal(paid.paymentStatus, 'OVERPAID');
      assert.equal(paid.overpaidAmount, 4500);
    }
  });
});
