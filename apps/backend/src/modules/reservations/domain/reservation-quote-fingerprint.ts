import { createHash } from 'node:crypto';

import type { ReservationQuote } from './reservation-quote';

/**
 * Stable checksum of all displayed booking terms. Recalculated under the vehicle
 * row lock when creating the reservation; clients cannot substitute stale terms.
 */
export function createReservationQuoteFingerprint(
  quote: Omit<ReservationQuote, 'fingerprint'>,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        vehicleId: quote.vehicleId,
        pickupBranchId: quote.pickupBranchId ?? null,
        returnBranchId: quote.returnBranchId ?? null,
        pickupBranchName: quote.pickupBranchName ?? null,
        returnBranchName: quote.returnBranchName ?? null,
        vehicle: quote.vehicleSnapshot,
        startAt: quote.startAt.toISOString(),
        endAt: quote.endAt.toISOString(),
        dailyRate: quote.dailyRate,
        rentalDays: quote.rentalDays,
        currency: quote.currency,
        totalPriceCents: quote.totalPriceCents,
        depositAmountCents: quote.depositAmountCents,
        includedKmSnapshot: quote.includedKmSnapshot,
        extraKmRateSnapshot: quote.extraKmRateSnapshot,
        lateReturnHourlyRateSnapshot: quote.lateReturnHourlyRateSnapshot,
      }),
    )
    .digest('hex');
}
