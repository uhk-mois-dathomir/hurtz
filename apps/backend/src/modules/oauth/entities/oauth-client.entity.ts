import { Column, Entity, PrimaryColumn, Index } from 'typeorm';

@Entity({ name: 'oauth_clients' })
@Index('idx_oauth_clients_created_at', { synchronize: false })
export class OAuthClient {
  @PrimaryColumn({ type: 'uuid' })
  clientId!: string;

  @Column({ type: 'varchar', length: 120 })
  clientName!: string;

  @Column({ type: 'jsonb' })
  redirectUris!: string[];

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
