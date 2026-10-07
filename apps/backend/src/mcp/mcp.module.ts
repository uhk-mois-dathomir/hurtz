import { Module } from '@nestjs/common';

import { ReservationsModule } from '../modules/reservations/reservations.module';
import { McpService } from './services/mcp.service';

@Module({
  imports: [ReservationsModule],
  providers: [McpService],
  exports: [McpService],
})
export class McpModule {}
