import { Check, Column, Entity, ForeignKey, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'vehicle_images' })
@Index('idx_vehicle_images_order', ['vehicleId', 'position'], { unique: true })
@Check('chk_vehicle_image_position', 'position BETWEEN 0 AND 19')
@Check('chk_vehicle_image_url', "url ~ '^https?://[^[:space:]]+$'")
@Check('chk_vehicle_image_description', 'length(btrim(description)) > 0')
export class VehicleImage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ForeignKey('vehicles', 'id', { name: 'fk_vehicle_image_vehicle', onDelete: 'CASCADE' })
  @Column({ type: 'uuid' })
  vehicleId!: string;

  @Column({ type: 'varchar', length: 2048 })
  url!: string;

  @Column({ type: 'smallint' })
  position!: number;

  @Column({ type: 'varchar', length: 240 })
  description!: string;
}
