import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AssistantPendingAction } from './entities/pending-action.entity';
import { AssistantActionRepository } from './repositories/pending-action.repository';

@Module({
  imports: [TypeOrmModule.forFeature([AssistantPendingAction])],
  providers: [AssistantActionRepository],
  exports: [AssistantActionRepository],
})
export class ApprovalsModule {}
