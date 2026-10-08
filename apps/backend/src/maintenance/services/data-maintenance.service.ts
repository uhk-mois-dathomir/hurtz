import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AssistantRepository } from '../../assistant/repositories/assistant.repository';
import { AssistantActionRepository } from '../../modules/approvals/repositories/pending-action.repository';
import { AuthService } from '../../modules/auth/services/auth.service';
import { ReservationsService } from '../../modules/reservations/services/reservations.service';

const CLEANUP_INTERVAL_MS = 60 * 60_000;
const CONVERSATION_BATCH_SIZE = 500;
const IDEMPOTENCY_BATCH_SIZE = 500;
const DAY_MS = 86_400_000;

@Injectable()
export class DataMaintenanceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DataMaintenanceService.name);
  private interval?: ReturnType<typeof setInterval>;
  private isRunning = false;

  constructor(
    private readonly authService: AuthService,
    private readonly actions: AssistantActionRepository,
    private readonly conversations: AssistantRepository,
    private readonly config: ConfigService,
    private readonly reservations: ReservationsService,
  ) {}

  onModuleInit(): void {
    void this.runSafe();
    this.interval = setInterval(() => { void this.runSafe(); }, CLEANUP_INTERVAL_MS);
    this.interval.unref();
  }

  onModuleDestroy(): void {
    if (this.interval !== undefined) clearInterval(this.interval);
  }

  async runOnce(now = new Date()): Promise<void> {
    const retentionDays = this.config.getOrThrow<number>('DATA_RETENTION_DAYS');
    const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
    await this.authService.cleanupExpiredSessions();
    await this.actions.expirePendingActions(now);
    await this.actions.deleteOldResolvedActions(cutoff);
    const removedIdempotency = await this.reservations.deleteExpiredIdempotencyKeys(cutoff, IDEMPOTENCY_BATCH_SIZE);
    this.logger.log(`Old reservation idempotency keys removed: ${removedIdempotency}`);
    const removed = await this.conversations.deleteOldConversations(cutoff, CONVERSATION_BATCH_SIZE);
    this.logger.log(`Old assistant conversations removed: ${removed}`);
  }

  private async runSafe(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      await this.runOnce();
    } catch (error: unknown) {
      this.logger.error('Scheduled data cleanup failed', error instanceof Error ? error.stack : undefined);
    } finally {
      this.isRunning = false;
    }
  }
}
