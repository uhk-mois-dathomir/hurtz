import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity({ name: 'rate_limit_windows' })
@Index('idx_rate_limit_windows_expiry', ['expiresAt'])
export class RateLimitWindow {
  @PrimaryColumn({ type: 'varchar', length: 64 }) keyHash!: string;
  @Column({ type: 'integer' }) count!: number;
  @Column({ type: 'timestamptz' }) expiresAt!: Date;
}
