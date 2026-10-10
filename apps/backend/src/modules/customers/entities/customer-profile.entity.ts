import type { DriverLicenseCategory } from '../types/driver-license-category';
import { Check, Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'customer_profiles' })
@Check(
  'chk_license_categories',
  `"driverLicenseCategories" <@ ARRAY['AM','A1','A2','A','B1','B','BE','C1','C1E','C','CE','D1','D1E','D','DE','T']::varchar[] AND array_position("driverLicenseCategories", NULL) IS NULL`,
)
@Check(
  'chk_license_details',
  '"driverLicenseNumber" IS NOT NULL OR ("driverLicenseValidUntil" IS NULL AND cardinality("driverLicenseCategories") = 0)',
)
@Check(
  'chk_verified_license_details',
  '"driverLicenseVerifiedAt" IS NULL OR ("driverLicenseValidUntil" IS NOT NULL AND cardinality("driverLicenseCategories") > 0)',
)
export class CustomerProfile {
  @PrimaryColumn({ type: 'uuid' }) userId!: string;
  @Column({ type: 'varchar', length: 32, nullable: true }) phone!: string | null;
  @Column({ type: 'varchar', length: 40, nullable: true }) driverLicenseNumber!: string | null;
  @Column({ type: 'date', nullable: true }) driverLicenseValidUntil!: string | null;
  @Column({ type: 'varchar', length: 4, array: true, default: () => "'{}'::varchar[]" })
  driverLicenseCategories!: DriverLicenseCategory[];
  @Column({ type: 'timestamptz', nullable: true }) driverLicenseVerifiedAt!: Date | null;
  @Column({ type: 'uuid', nullable: true }) driverLicenseVerifiedBy!: string | null;
  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' }) updatedAt!: Date;
}
