import { Check, Column, Entity, Index, PrimaryGeneratedColumn, ForeignKey } from 'typeorm';

import {
  nullableNumericTransformer,
  numericTransformer,
} from '../../../common/database/numeric.transformer';

export enum VehicleCategory {
  ECONOMY = 'ECONOMY',
  COMPACT = 'COMPACT',
  SUV = 'SUV',
  VAN = 'VAN',
  PREMIUM = 'PREMIUM',
}

export enum VehicleStatus {
  AVAILABLE = 'AVAILABLE',
  RENTED = 'RENTED',
  MAINTENANCE = 'MAINTENANCE',
  INACTIVE = 'INACTIVE',
}

export enum Transmission {
  MANUAL = 'MANUAL',
  AUTOMATIC = 'AUTOMATIC',
}

export enum FuelType {
  PETROL = 'PETROL',
  DIESEL = 'DIESEL',
  HYBRID = 'HYBRID',
  ELECTRIC = 'ELECTRIC',
}

@Entity({ name: 'vehicles' })
@Check('chk_vehicles_deposit', '"depositAmount" >= 0 AND "depositAmount" <= 99999999.99')
@Index('idx_vehicles_active_status', ['isActive', 'status'])
@Index('idx_vehicles_category_daily_rate', ['category', 'dailyRate'])
@Index('idx_vehicles_branch_name', ['branchName'])
@Index('idx_vehicles_registration_plate', ['registrationPlate'], { unique: true })
@Index('idx_vehicles_vin', ['vin'], { unique: true, where: 'vin IS NOT NULL' })
@Check(
  'vehicles_category_check',
  "((category)::text = ANY ((ARRAY['ECONOMY'::character varying, 'COMPACT'::character varying, 'SUV'::character varying, 'VAN'::character varying, 'PREMIUM'::character varying])::text[]))",
)
@Check(
  'vehicles_transmission_check',
  "((transmission)::text = ANY ((ARRAY['MANUAL'::character varying, 'AUTOMATIC'::character varying])::text[]))",
)
@Check(
  'vehicles_fuelType_check',
  "((\"fuelType\")::text = ANY ((ARRAY['PETROL'::character varying, 'DIESEL'::character varying, 'HYBRID'::character varying, 'ELECTRIC'::character varying])::text[]))",
)
@Check('vehicles_seats_check', '(seats > 0)')
@Check('vehicles_dailyRate_check', '("dailyRate" >= (0)::numeric)')
@Check(
  'vehicles_status_check',
  "((status)::text = ANY ((ARRAY['AVAILABLE'::character varying, 'RENTED'::character varying, 'MAINTENANCE'::character varying, 'INACTIVE'::character varying])::text[]))",
)
@Check('vehicles_odometerKm_check', '("odometerKm" >= 0)')
@Check('chk_vehicles_currency', "(currency ~ '^[A-Z]{3}$'::text)")
@Check(
  'chk_vehicles_vin_format',
  "((vin IS NULL) OR ((vin)::text ~ '^[A-HJ-NPR-Z0-9]{17}$'::text))",
)
@Check(
  'chk_vehicles_coordinates',
  "(((latitude IS NULL) = (longitude IS NULL)) AND ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)) AND ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))",
)
@Index('idx_vehicles_branch_id', { synchronize: false })
@Check(
  'chk_vehicle_rental_rules',
  '"includedKmPerDay" BETWEEN 0 AND 1000000 AND "extraKmRate" BETWEEN 0 AND 99999999.99 AND "lateReturnHourlyRate" BETWEEN 0 AND 99999999.99',
)
export class Vehicle {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 80 })
  make!: string;

  @Column({ type: 'varchar', length: 80 })
  model!: string;

  @Column({ type: 'varchar', length: 20 })
  registrationPlate!: string;

  // Vehicles created before VIN migration may temporarily have NULL VIN.
  @Column({ type: 'varchar', length: 17, nullable: true })
  vin!: string | null;

  @Column({ type: 'varchar', length: 32 })
  category!: VehicleCategory;

  @Column({ type: 'varchar', length: 32 })
  transmission!: Transmission;

  @Column({ type: 'varchar', length: 32 })
  fuelType!: FuelType;

  @Column({ type: 'smallint' })
  seats!: number;

  @Column({ type: 'numeric', precision: 10, scale: 2, transformer: numericTransformer })
  dailyRate!: number;

  @Column({ type: 'char', length: 3, default: 'CZK' })
  currency!: string;

  @Column({ type: 'numeric', precision: 10, scale: 2, default: 0, transformer: numericTransformer })
  depositAmount!: number;

  @Column({ type: 'integer', nullable: true })
  includedKmPerDay!: number | null;

  @Column({ type: 'numeric', precision: 10, scale: 2, default: 0, transformer: numericTransformer })
  extraKmRate!: number;

  @Column({ type: 'numeric', precision: 10, scale: 2, default: 0, transformer: numericTransformer })
  lateReturnHourlyRate!: number;

  @Column({ type: 'varchar', length: 32, default: VehicleStatus.AVAILABLE })
  status!: VehicleStatus;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ type: 'integer', default: 0 })
  odometerKm!: number;

  @ForeignKey('branches', 'id', {
    name: 'fk_vehicles_branch_id',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid' })
  branchId!: string;

  @ForeignKey('branches', 'name', {
    name: 'fk_vehicles_branch_name',
    onDelete: 'RESTRICT',
    onUpdate: 'CASCADE',
  })
  @Column({ type: 'varchar', length: 120 })
  branchName!: string;

  @Column({
    type: 'numeric',
    precision: 9,
    scale: 6,
    nullable: true,
    transformer: nullableNumericTransformer,
  })
  latitude!: number | null;

  @Column({
    type: 'numeric',
    precision: 9,
    scale: 6,
    nullable: true,
    transformer: nullableNumericTransformer,
  })
  longitude!: number | null;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  updatedAt!: Date;
}
