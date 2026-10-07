import { Module } from '@nestjs/common';

import { AuthModule } from '../modules/auth/auth.module';
import { ReservationsModule } from '../modules/reservations/reservations.module';
import { McpService } from './services/mcp.service';

@Module({
  imports: [AuthModule, ReservationsModule],
  providers: [McpService],
  exports: [McpService],
})
export class McpModule {}
