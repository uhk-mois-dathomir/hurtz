import { Logger as NestLogger } from '@nestjs/common';
import type { Logger } from 'typeorm';

/** SQL and bind parameters can contain credentials or personal data. */
export class SlowQueryLogger implements Logger {
  private readonly logger = new NestLogger('Database');

  logQuery(): void {}
  logQueryError(): void {}
  logSchemaBuild(): void {}
  logMigration(): void {}
  log(): void {}

  logQuerySlow(time: number): void {
    this.logger.warn({ event: 'slow_query', durationMs: time });
  }
}
