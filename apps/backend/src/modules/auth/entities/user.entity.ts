import { Column, Entity, Index, OneToMany, PrimaryGeneratedColumn, Check } from 'typeorm';

import { AuthSession } from './auth-session.entity';

export enum UserRole {
  CUSTOMER = 'CUSTOMER',
  ADMIN = 'ADMIN',
}

export enum AccountStatus {
  ENABLED = 'ENABLED',
  PENDING = 'PENDING',
}

@Entity({ name: 'users' })
@Index('idx_users_email', ['email'], { unique: true })
@Check('users_role_check', "\"role\" IN ('CUSTOMER','ADMIN')")
@Check('users_account_status_check', "\"accountStatus\" IN ('ENABLED','PENDING')")
@Check(
  'users_password_status_check',
  '("accountStatus" = \'ENABLED\' AND "passwordHash" IS NOT NULL) OR ("accountStatus" = \'PENDING\' AND "passwordHash" IS NULL AND "role" = \'CUSTOMER\')',
)
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 120 })
  fullName!: string;

  @Column({ type: 'varchar', length: 254 })
  email!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  passwordHash!: string | null;

  @Column({ type: 'varchar', length: 32, default: UserRole.CUSTOMER })
  role!: UserRole;

  @Column({ type: 'varchar', length: 32, default: AccountStatus.ENABLED })
  accountStatus!: AccountStatus;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  // Security epoch: invalidates all older OAuth grants on password change or logout-all.
  @Column({ type: 'integer', default: 0 })
  authVersion!: number;

  @OneToMany(() => AuthSession, (session) => session.user)
  sessions!: AuthSession[];

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  updatedAt!: Date;

  canSignIn(): boolean {
    return (
      this.isActive && this.accountStatus === AccountStatus.ENABLED && this.passwordHash !== null
    );
  }
}
