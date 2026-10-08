import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

export enum OAuthGrantType {
  AUTH_REQUEST = 'AUTH_REQUEST',
  CODE = 'CODE',
  ACCESS = 'ACCESS',
  REFRESH = 'REFRESH',
}

@Entity({ name: 'oauth_grants' })
@Index('idx_oauth_grants_expiry', ['expiresAt'])
export class OAuthGrant {
  @PrimaryColumn({ type: 'char', length: 64 })
  tokenHash!: string;

  @Column({ type: 'varchar', length: 16 })
  type!: OAuthGrantType;

  @Column({ type: 'uuid' })
  clientId!: string;

  @Column({ type: 'uuid', nullable: true })
  userId!: string | null;

  // The account credential epoch at the time the grant was issued.
  @Column({ type: 'integer', nullable: true })
  authVersion!: number | null;

  @Column({ type: 'uuid', nullable: true })
  familyId!: string | null;

  // Spent refresh tokens remain stored until expiry to detect reuse.
  @Column({ type: 'timestamptz', nullable: true })
  usedAt!: Date | null;

  @Column({ type: 'varchar', length: 2048 })
  resource!: string;

  @Column({ type: 'varchar', length: 255 })
  scope!: string;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  redirectUri!: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  codeChallenge!: string | null;

  @Column({ type: 'varchar', length: 512, nullable: true })
  state!: string | null;

  @Column({ type: 'timestamptz' })
  expiresAt!: Date;
}
