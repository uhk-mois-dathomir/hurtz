import type { ReservationVehicleSnapshot } from '../entities/reservation.entity';

/** Server-computed terms confirmed by a customer before booking. */
export interface ReservationQuote {
  readonly vehicleId: string;
  readonly vehicleSnapshot: ReservationVehicleSnapshot;
  readonly startAt: Date;
  readonly endAt: Date;
  readonly dailyRate: number;
  readonly rentalDays: number;
  readonly currency: string;
  readonly totalPrice: number;
  readonly totalPriceCents: number;
  readonly fingerprint: string;
}
