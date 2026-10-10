import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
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

export enum ReservationStatus {
  CONFIRMED = 'CONFIRMED',
  CANCELLED = 'CANCELLED',
  COMPLETED = 'COMPLETED',
  NO_SHOW = 'NO_SHOW',
}

@Entity({ name: 'reservations' })
@Check(
  'chk_reservations_deposit',
  '"depositAmountSnapshot" >= 0 AND "depositAmountSnapshot" <= 99999999.99',
)
@Index('idx_reservations_vehicle_interval', ['vehicleId', 'startAt', 'endAt'])
@Index('idx_reservations_customer_email_start_at', ['customerEmail', 'startAt'])
@Index('idx_reservations_customer_user_start_at', ['customerUserId', 'startAt'])
export class Reservation {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  vehicleId!: string;

  // Preserve the vehicle shown to the customer when the booking was made.
  @Column({ type: 'jsonb' })
  vehicleSnapshot!: ReservationVehicleSnapshot;

  @ManyToOne(() => Vehicle, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'vehicleId' })
  vehicle!: Vehicle;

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

  @Column({ type: 'numeric', precision: 10, scale: 2, default: 0, transformer: numericTransformer })
  depositAmountSnapshot!: number;

  @Column({ type: 'varchar', length: 32, default: ReservationStatus.CONFIRMED })
  status!: ReservationStatus;

  @Column({ type: 'timestamptz', nullable: true })
  pickupAt!: Date | null;

  @Column({ type: 'integer', nullable: true })
  pickupOdometerKm!: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  returnAt!: Date | null;

  @Column({ type: 'integer', nullable: true })
  returnOdometerKm!: number | null;

  @Column({ type: 'uuid' })
  pickupBranchId!: string;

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

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
