import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { LlmModule } from '../integrations/llm/llm.module';
import { McpModule } from '../mcp/mcp.module';
import { AuthModule } from '../modules/auth/auth.module';
import { AssistantController } from './controllers/assistant.controller';
import { AssistantConversation } from './entities/assistant-conversation.entity';
import { AssistantMessage } from './entities/assistant-message.entity';
import { AssistantPendingAction } from './entities/assistant-pending-action.entity';
import { AssistantRepository } from './repositories/assistant.repository';
import { AssistantActionRepository } from './repositories/assistant-action.repository';
import { AssistantService } from './services/assistant.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([AssistantConversation, AssistantMessage, AssistantPendingAction]),
    AuthModule,
    LlmModule,
    McpModule,
  ],
  controllers: [AssistantController],
  providers: [AssistantRepository, AssistantActionRepository, AssistantService],
})
export class AssistantModule {}
