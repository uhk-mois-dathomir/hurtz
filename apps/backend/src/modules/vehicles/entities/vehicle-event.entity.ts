import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

import { nullableNumericTransformer } from '../../../common/database/numeric.transformer';
import { VehicleStatus } from './vehicle.entity';

export enum VehicleEventType {
  VEHICLE_CREATED = 'VEHICLE_CREATED',
  FLEET_UPDATED = 'FLEET_UPDATED',
  RENTAL_PICKUP = 'RENTAL_PICKUP',
  RENTAL_RETURN = 'RENTAL_RETURN',
}

@Entity({ name: 'vehicle_events' })
@Index('idx_vehicle_events_vehicle_created', ['vehicleId', 'createdAt'])
export class VehicleEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  vehicleId!: string;

  @Column({ type: 'varchar', length: 32 })
  eventType!: VehicleEventType;

  @Column({ type: 'uuid', nullable: true })
  actorUserId!: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  status!: VehicleStatus | null;

  @Column({ type: 'integer', nullable: true })
  odometerKm!: number | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  branchName!: string | null;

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

  @Column({ type: 'jsonb', nullable: true })
  metadata!: Record<string, unknown> | null;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
