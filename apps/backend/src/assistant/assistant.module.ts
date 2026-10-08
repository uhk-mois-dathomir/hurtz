import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { LlmModule } from '../integrations/llm/llm.module';
import { McpModule } from '../mcp/mcp.module';
import { AuthModule } from '../modules/auth/auth.module';
import { ApprovalsModule } from '../modules/approvals/approvals.module';
import { AssistantController } from './controllers/assistant.controller';
import { AssistantConversation } from './entities/assistant-conversation.entity';
import { AssistantMessage } from './entities/assistant-message.entity';
import { AssistantRepository } from './repositories/assistant.repository';
import { AssistantService } from './services/assistant.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([AssistantConversation, AssistantMessage]),
    ApprovalsModule,
    AuthModule,
    LlmModule,
    McpModule,
  ],
  controllers: [AssistantController],
  providers: [AssistantRepository, AssistantService],
  exports: [AssistantRepository],
})
export class AssistantModule {}
