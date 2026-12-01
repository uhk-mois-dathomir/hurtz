import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Exclusion,
  ForeignKey,
} from 'typeorm';

import { numericTransformer } from '../../../common/database/numeric.transformer';
import { Vehicle } from '../../vehicles/entities/vehicle.entity';

export type ReservationVehicleSnapshot = Pick<
  Vehicle,
  | 'id'
  | 'make'
  | 'model'
  | 'category'
  | 'transmission'
  | 'fuelType'
  | 'seats'
  | 'dailyRate'
  | 'currency'
  | 'branchName'
>;

export interface DriverVerificationSnapshot {
  customerUserId: string;
  driverLicenseNumber: string;
  driverLicenseValidUntil: string;
  driverLicenseCategories: string[];
  capturedAt: string;
}

export enum ReservationStatus {
  CONFIRMED = 'CONFIRMED',
  CANCELLED = 'CANCELLED',
  COMPLETED = 'COMPLETED',
  NO_SHOW = 'NO_SHOW',
}

@Entity({ name: 'reservations' })
@Index('idx_reservations_customer_search_trgm', { synchronize: false })
@Index('idx_reservations_number', ['reservationNumber'], { unique: true })
@Check('chk_reservation_number', '"reservationNumber" ~ \'^HZ-[0-9]+$\'')
@Index('idx_reservations_vehicle_interval', ['vehicleId', 'startAt', 'endAt'])
@Index('idx_reservations_customer_email_start_at', ['customerEmail', 'startAt'])
@Index('idx_reservations_customer_user_start_at', ['customerUserId', 'startAt'])
@Check('chk_reservations_pickup_pair', '(("pickupAt" IS NULL) = ("pickupOdometerKm" IS NULL))')
@Check('reservations_totalPrice_check', '("totalPrice" >= (0)::numeric)')
@Check('chk_reservation_interval', '("endAt" > "startAt")')
@Check('chk_reservations_return_pair', '(("returnAt" IS NULL) = ("returnOdometerKm" IS NULL))')
@Check(
  'chk_reservations_pickup_odometer',
  '(("pickupOdometerKm" IS NULL) OR ("pickupOdometerKm" >= 0))',
)
@Check(
  'chk_reservations_return_odometer',
  '(("returnOdometerKm" IS NULL) OR ("returnOdometerKm" >= 0))',
)
@Check(
  'chk_reservations_return_requires_pickup',
  '(("returnAt" IS NULL) OR ("pickupAt" IS NOT NULL))',
)
@Check(
  'chk_reservations_return_after_pickup',
  '(("returnAt" IS NULL) OR ("returnAt" >= "pickupAt"))',
)
@Check(
  'chk_reservations_odometer_progress',
  '(("returnOdometerKm" IS NULL) OR ("pickupOdometerKm" IS NULL) OR ("returnOdometerKm" >= "pickupOdometerKm"))',
)
@Check('chk_reservations_currency', "(currency ~ '^[A-Z]{3}$'::text)")
@Check('chk_reservations_booked_total_price', '("bookedTotalPrice" >= (0)::numeric)')
@Check('chk_reservations_daily_rate_snapshot', '("dailyRateSnapshot" >= (0)::numeric)')
@Check('chk_reservations_rental_days', '("rentalDays" > 0)')
@Check('reservations_status_check', "\"status\" IN ('CONFIRMED','CANCELLED','COMPLETED','NO_SHOW')")
@Check(
  'chk_reservations_lifecycle',
  '(status = \'CONFIRMED\' AND "returnAt" IS NULL) OR (status = \'COMPLETED\' AND "pickupAt" IS NOT NULL AND "returnAt" IS NOT NULL) OR (status IN (\'CANCELLED\',\'NO_SHOW\') AND "pickupAt" IS NULL AND "returnAt" IS NULL)',
)
@Check(
  'chk_reservations_pickup_fuel',
  '(("pickupFuelPercent" >= 0) AND ("pickupFuelPercent" <= 100))',
)
@Check(
  'chk_reservations_return_fuel',
  '(("returnFuelPercent" >= 0) AND ("returnFuelPercent" <= 100))',
)
@Check(
  'chk_reservations_handover',
  '((("pickupAt" IS NOT NULL) OR (("pickupFuelPercent" IS NULL) AND ("pickupConditionNotes" IS NULL))) AND (("returnAt" IS NOT NULL) OR (("returnFuelPercent" IS NULL) AND ("returnConditionNotes" IS NULL))))',
)
@Exclusion(
  'reservations_no_overlap',
  'USING gist ("vehicleId" WITH =, tstzrange(LEAST("startAt", "pickupAt"), "endAt", \'[)\'::text) WITH &&) WHERE (((status)::text = \'CONFIRMED\'::text))',
)
@Index('idx_reservations_open_rental', { synchronize: false })
@Index('idx_reservations_pickup_branch', { synchronize: false })
@Index('idx_reservations_return_branch', { synchronize: false })
@Check(
  'chk_reservations_cancellation',
  '(status = \'CANCELLED\') = ("cancelledAt" IS NOT NULL) AND ("cancellationReason" IS NULL OR (status = \'CANCELLED\' AND length(btrim("cancellationReason")) > 0))',
)
@Check(
  'chk_reservations_dropoff_report',
  `("afterHoursReturnReportedAt" IS NULL AND "afterHoursReturnNotes" IS NULL AND "afterHoursReturnInstructionsSnapshot" IS NULL) OR ("afterHoursReturnReportedAt" IS NOT NULL AND "pickupAt" IS NOT NULL AND "afterHoursReturnReportedAt" >= "pickupAt" AND status IN ('CONFIRMED', 'COMPLETED') AND "afterHoursReturnInstructionsSnapshot" IS NOT NULL AND length(btrim("afterHoursReturnInstructionsSnapshot")) > 0)`,
)
@Index('idx_reservations_unverified_dropoff', { synchronize: false })
export class Reservation {
  /** Net rental amount paid, loaded by the reservations repository for read models; not a column. */
  rentalPaidCents?: number;

  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    type: 'varchar',
    length: 32,
    default: () => 'next_reservation_number()',
    insert: false,
    update: false,
  })
  reservationNumber!: string;

  @Column({ type: 'uuid' })
  vehicleId!: string;

  // Preserve the vehicle shown to the customer when the booking was made.
  @Column({ type: 'jsonb' })
  vehicleSnapshot!: ReservationVehicleSnapshot;

  @ManyToOne(() => Vehicle, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'vehicleId', foreignKeyConstraintName: 'reservations_vehicleId_fkey' })
  vehicle!: Vehicle;

  @ForeignKey('users', 'id', {
    name: 'fk_reservations_customer_user',
    onDelete: 'SET NULL',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid', nullable: true })
  customerUserId!: string | null;

  @Column({ type: 'varchar', length: 120 })
  customerName!: string;

  @Column({ type: 'varchar', length: 254 })
  customerEmail!: string;

  @Column({ type: 'timestamptz' })
  startAt!: Date;

  @Column({ type: 'timestamptz' })
  endAt!: Date;

  @Column({ type: 'numeric', precision: 10, scale: 2, transformer: numericTransformer })
  dailyRateSnapshot!: number;

  @Column({ type: 'integer' })
  rentalDays!: number;

  @Column({ type: 'char', length: 3, default: 'CZK' })
  currency!: string;

  @Column({ type: 'numeric', precision: 10, scale: 2, transformer: numericTransformer })
  totalPrice!: number;

  /** Price accepted at booking; totalPrice follows later changes of the rental dates. */
  @Column({ type: 'numeric', precision: 10, scale: 2, transformer: numericTransformer })
  bookedTotalPrice!: number;

  @Column({ type: 'jsonb', nullable: true })
  driverVerificationSnapshot!: DriverVerificationSnapshot | null;

  @Column({ type: 'varchar', length: 32, default: ReservationStatus.CONFIRMED })
  status!: ReservationStatus;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  cancellationReason!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  pickupAt!: Date | null;

  @Column({ type: 'integer', nullable: true })
  pickupOdometerKm!: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  returnAt!: Date | null;

  @Column({ type: 'integer', nullable: true })
  returnOdometerKm!: number | null;

  @ForeignKey('branches', 'id', {
    name: 'fk_reservations_pickup_branch',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid' })
  pickupBranchId!: string;

  @ForeignKey('branches', 'id', {
    name: 'fk_reservations_return_branch',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid' })
  returnBranchId!: string;

  @Column({ type: 'varchar', length: 120 })
  pickupBranchNameSnapshot!: string;

  @Column({ type: 'varchar', length: 120 })
  returnBranchNameSnapshot!: string;

  @Column({ type: 'smallint', nullable: true })
  pickupFuelPercent!: number | null;

  @Column({ type: 'smallint', nullable: true })
  returnFuelPercent!: number | null;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  pickupConditionNotes!: string | null;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  returnConditionNotes!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  afterHoursReturnReportedAt!: Date | null;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  afterHoursReturnNotes!: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  afterHoursReturnInstructionsSnapshot!: string | null;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
