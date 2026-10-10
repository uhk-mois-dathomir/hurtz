import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'customer_profiles' })
export class CustomerProfile {
  @PrimaryColumn({ type: 'uuid' }) userId!: string;
  @Column({ type: 'varchar', length: 32, nullable: true }) phone!: string | null;
  @Column({ type: 'varchar', length: 40, nullable: true }) driverLicenseNumber!: string | null;
  @Column({ type: 'timestamptz', nullable: true }) driverLicenseVerifiedAt!: Date | null;
  @Column({ type: 'uuid', nullable: true }) driverLicenseVerifiedBy!: string | null;
  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' }) updatedAt!: Date;
}
