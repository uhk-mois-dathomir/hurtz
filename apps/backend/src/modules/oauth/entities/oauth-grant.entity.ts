import { Column, Entity, Index, PrimaryColumn, Check, ForeignKey } from 'typeorm';

export enum OAuthGrantType {
  AUTH_REQUEST = 'AUTH_REQUEST',
  CODE = 'CODE',
  ACCESS = 'ACCESS',
  REFRESH = 'REFRESH',
}

@Entity({ name: 'oauth_grants' })
@Index('idx_oauth_grants_expiry', ['expiresAt'])
@Check(
  'oauth_grants_type_check',
  "((type)::text = ANY ((ARRAY['AUTH_REQUEST'::character varying, 'CODE'::character varying, 'ACCESS'::character varying, 'REFRESH'::character varying])::text[]))",
)
@Index('idx_oauth_grants_user_client', { synchronize: false })
@Index('idx_oauth_grants_family', { synchronize: false })
export class OAuthGrant {
  @PrimaryColumn({ type: 'char', length: 64 })
  tokenHash!: string;

  @Column({ type: 'varchar', length: 16 })
  type!: OAuthGrantType;

  @ForeignKey('oauth_clients', 'clientId', {
    name: 'oauth_grants_clientId_fkey',
    onDelete: 'CASCADE',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid' })
  clientId!: string;

  @ForeignKey('users', 'id', {
    name: 'oauth_grants_userId_fkey',
    onDelete: 'CASCADE',
    onUpdate: 'NO ACTION',
  })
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
