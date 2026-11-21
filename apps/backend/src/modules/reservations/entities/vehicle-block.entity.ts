import {
  Check,
  Column,
  Entity,
  Exclusion,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { Vehicle } from '../../vehicles/entities/vehicle.entity';

@Entity({ name: 'vehicle_blocks' })
@Index('idx_vehicle_blocks_vehicle_dates', ['vehicleId', 'startAt', 'endAt'])
@Check('chk_vehicle_blocks_interval', '("endAt" > "startAt")')
@Check('chk_vehicle_blocks_reason', '(length(TRIM(BOTH FROM reason)) > 0)')
@Exclusion(
  'vehicle_blocks_no_overlap',
  'USING gist ("vehicleId" WITH =, tstzrange("startAt", "endAt", \'[)\'::text) WITH &&)',
)
export class VehicleBlock {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  vehicleId!: string;

  @ManyToOne(() => Vehicle, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'vehicleId', foreignKeyConstraintName: 'vehicle_blocks_vehicleId_fkey' })
  vehicle!: Vehicle;

  @Column({ type: 'timestamptz' })
  startAt!: Date;

  @Column({ type: 'timestamptz' })
  endAt!: Date;

  @Column({ type: 'varchar', length: 240 })
  reason!: string;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
