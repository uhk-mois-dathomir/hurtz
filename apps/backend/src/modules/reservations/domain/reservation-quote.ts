import type { ReservationVehicleSnapshot } from '../entities/reservation.entity';

/** Server-computed terms confirmed by a customer before booking. */
export interface ReservationQuote {
  readonly vehicleId: string;
  readonly pickupBranchId: string;
  readonly returnBranchId: string;
  readonly pickupBranchName: string;
  readonly returnBranchName: string;
  readonly vehicleSnapshot: ReservationVehicleSnapshot;
  readonly startAt: Date;
  readonly endAt: Date;
  readonly dailyRate: number;
  readonly rentalDays: number;
  readonly currency: string;
  readonly includedKmSnapshot: number | null;
  readonly extraKmRateSnapshot: number;
  readonly lateReturnHourlyRateSnapshot: number;
  readonly totalPrice: number;
  readonly totalPriceCents: number;
  readonly depositAmount: number;
  readonly depositAmountCents: number;
  readonly fingerprint: string;
}
