import { Column, Entity, Index, PrimaryGeneratedColumn, Check, ForeignKey } from 'typeorm';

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
@Check(
  'vehicle_events_eventType_check',
  "((\"eventType\")::text = ANY ((ARRAY['VEHICLE_CREATED'::character varying, 'FLEET_UPDATED'::character varying, 'RENTAL_PICKUP'::character varying, 'RENTAL_RETURN'::character varying])::text[]))",
)
@Check(
  'chk_vehicle_events_coordinates',
  "(((latitude IS NULL) = (longitude IS NULL)) AND ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)) AND ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))",
)
@Index('idx_vehicle_events_actor_created', { synchronize: false })
export class VehicleEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ForeignKey('vehicles', 'id', {
    name: 'vehicle_events_vehicleId_fkey',
    onDelete: 'CASCADE',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid' })
  vehicleId!: string;

  @Column({ type: 'varchar', length: 32 })
  eventType!: VehicleEventType;

  @ForeignKey('users', 'id', {
    name: 'fk_vehicle_events_actor',
    onDelete: 'SET NULL',
    onUpdate: 'NO ACTION',
  })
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
