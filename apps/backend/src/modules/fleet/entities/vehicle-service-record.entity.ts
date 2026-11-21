import { Check, Column, Entity, ForeignKey, Index, PrimaryGeneratedColumn } from 'typeorm';

import { numericTransformer } from '../../../common/database/numeric.transformer';

@Entity({ name: 'vehicle_service_records' })
@Index('idx_service_records_vehicle_completed', ['vehicleId', 'completedAt'])
@Index('idx_service_records_block', ['vehicleBlockId'], {
  unique: true,
  where: '"vehicleBlockId" IS NOT NULL',
})
@Index('idx_service_records_recorder', ['recordedBy'])
@Check('chk_service_cost', 'cost >= 0 AND cost <= 99999999.99')
@Check('chk_service_odometer', '"odometerKm" >= 0')
@Check('chk_service_currency', "currency ~ '^[A-Z]{3}$'")
@Check('chk_service_result', 'length(btrim(result)) > 0')
export class VehicleServiceRecord {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ForeignKey('vehicles', 'id', { name: 'fk_service_vehicle', onDelete: 'RESTRICT' })
  @Column({ type: 'uuid' })
  vehicleId!: string;

  @ForeignKey('vehicle_blocks', 'id', { name: 'fk_service_block', onDelete: 'SET NULL' })
  @Column({ type: 'uuid', nullable: true })
  vehicleBlockId!: string | null;

  @Column({ type: 'timestamptz' })
  completedAt!: Date;

  @Column({ type: 'varchar', length: 2000 })
  result!: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  provider!: string | null;

  @Column({ type: 'numeric', precision: 10, scale: 2, transformer: numericTransformer })
  cost!: number;

  @Column({ type: 'char', length: 3 })
  currency!: string;

  @Column({ type: 'integer' })
  odometerKm!: number;

  @ForeignKey('users', 'id', { name: 'fk_service_recorder', onDelete: 'RESTRICT' })
  @Column({ type: 'uuid' })
  recordedBy!: string;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
