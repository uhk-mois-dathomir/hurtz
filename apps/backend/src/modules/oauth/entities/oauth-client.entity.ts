import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'oauth_clients' })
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
