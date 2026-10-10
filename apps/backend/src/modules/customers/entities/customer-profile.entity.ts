import type { DriverLicenseCategory } from '../types/driver-license-category';
import { Check, Column, Entity, PrimaryColumn, ForeignKey, Index } from 'typeorm';

@Entity({ name: 'customer_profiles' })
@Check('chk_customer_birth_date', '"dateOfBirth" <= (CURRENT_TIMESTAMP AT TIME ZONE \'UTC\')::date')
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
@Check('chk_customer_phone', "((phone)::text ~ '^\\+?[0-9][0-9 ()-]{5,30}[0-9]$'::text)")
@Check(
  'chk_customer_license',
  '(("driverLicenseNumber")::text ~ \'^[A-Z0-9][A-Z0-9 -]{3,38}[A-Z0-9]$\'::text)',
)
@Check(
  'chk_customer_verification',
  '((("driverLicenseVerifiedAt" IS NULL) = ("driverLicenseVerifiedBy" IS NULL)) AND (("driverLicenseVerifiedAt" IS NULL) OR ("driverLicenseNumber" IS NOT NULL)))',
)
@Index('idx_customer_profiles_verifier', { synchronize: false })
export class CustomerProfile {
  @ForeignKey('users', 'id', {
    name: 'customer_profiles_userId_fkey',
    onDelete: 'CASCADE',
    onUpdate: 'NO ACTION',
  })
  @PrimaryColumn({ type: 'uuid' })
  userId!: string;
  @Column({ type: 'date', nullable: true }) dateOfBirth!: string | null;
  @Column({ type: 'varchar', length: 32, nullable: true }) phone!: string | null;
  @Column({ type: 'varchar', length: 40, nullable: true }) driverLicenseNumber!: string | null;
  @Column({ type: 'date', nullable: true }) driverLicenseValidUntil!: string | null;
  @Column({ type: 'varchar', length: 4, array: true, default: () => "'{}'" })
  driverLicenseCategories!: DriverLicenseCategory[];
  @Column({ type: 'timestamptz', nullable: true }) driverLicenseVerifiedAt!: Date | null;
  @ForeignKey('users', 'id', {
    name: 'customer_profiles_driverLicenseVerifiedBy_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid', nullable: true })
  driverLicenseVerifiedBy!: string | null;
  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' }) updatedAt!: Date;
}
