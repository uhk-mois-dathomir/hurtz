import { Check, Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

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

  @Column({ type: 'varchar', length: 32, default: VehicleStatus.AVAILABLE })
  status!: VehicleStatus;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ type: 'integer', default: 0 })
  odometerKm!: number;

  @Column({ type: 'uuid' })
  branchId!: string;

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
