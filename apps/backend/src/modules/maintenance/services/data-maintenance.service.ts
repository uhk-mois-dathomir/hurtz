import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';

import { AuthService } from '../../auth/services/auth.service';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { OAuthService } from '../../oauth/services/oauth.service';

export const DATA_CLEANUP_INTERVAL = 'data-cleanup';
const CLEANUP_INTERVAL_MS = 60 * 60_000;
const IDEMPOTENCY_BATCH_SIZE = 500;
const MAX_CLEANUP_BATCHES = 20;
const DAY_MS = 86_400_000;

@Injectable()
export class DataMaintenanceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DataMaintenanceService.name);
  private cleanup?: Promise<void>;
  private isStopping = false;

  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
    private readonly reservations: ReservationsService,
    private readonly oauth: OAuthService,
  ) {}

  onModuleInit(): void {
    this.startCleanup();
  }

  async onModuleDestroy(): Promise<void> {
    this.isStopping = true;
    // Finish the active run before TypeORM closes its connection pool.
    await this.cleanup;
  }

  async runOnce(now = new Date()): Promise<void> {
    const retentionDays = this.config.getOrThrow<number>('DATA_RETENTION_DAYS');
    const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
    await this.authService.cleanupExpiredSessions();
    await this.oauth.cleanupExpired(now);
    let removedIdempotency = 0;
    for (let batch = 0; batch < MAX_CLEANUP_BATCHES; batch += 1) {
      const removed = await this.reservations.deleteExpiredIdempotencyKeys(
        cutoff,
        IDEMPOTENCY_BATCH_SIZE,
      );
      removedIdempotency += removed;
      if (removed < IDEMPOTENCY_BATCH_SIZE) break;
    }
    this.logger.log(`Old reservation idempotency keys removed: ${removedIdempotency}`);
    const removedClients = await this.oauth.cleanupOrphanedClients(cutoff, IDEMPOTENCY_BATCH_SIZE);
    this.logger.log(`Unused OAuth clients removed: ${removedClients}`);
  }

  @Interval(DATA_CLEANUP_INTERVAL, CLEANUP_INTERVAL_MS)
  startCleanup(): void {
    if (this.isStopping || this.cleanup !== undefined) return;
    this.cleanup = this.runSafe().finally(() => {
      this.cleanup = undefined;
    });
  }

  private async runSafe(): Promise<void> {
    try {
      await this.runOnce();
    } catch (error: unknown) {
      this.logger.error(
        'Scheduled data cleanup failed',
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
