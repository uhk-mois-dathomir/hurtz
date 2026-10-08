import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Vehicle } from '../../vehicles/entities/vehicle.entity';

@Entity({ name: 'vehicle_blocks' })
@Index('idx_vehicle_blocks_vehicle_dates', ['vehicleId', 'startAt', 'endAt'])
export class VehicleBlock {
  @PrimaryGeneratedColumn('uuid')
  id!: string;
  @Column({ type: 'uuid' })
  vehicleId!: string;
  @ManyToOne(() => Vehicle, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'vehicleId' })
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
