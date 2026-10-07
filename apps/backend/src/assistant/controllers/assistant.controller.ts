import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { CurrentUser } from '../../modules/auth/decorators/current-user.decorator';
import { AuthGuard } from '../../modules/auth/guards/auth.guard';
import type { AuthenticatedUser } from '../../modules/auth/services/auth.service';
import { AssistantChatDto } from '../dto/assistant-chat.dto';
import { AssistantChatResponseDto } from '../dto/assistant-chat-response.dto';
import { AssistantService } from '../services/assistant.service';

@ApiTags('assistant')
@ApiCookieAuth('hurtz-session')
@UseGuards(AuthGuard)
@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistantService: AssistantService) {}

  @Post('chat')
  @RateLimit({ limit: 30, windowMs: 60_000, scope: 'assistant-chat' })
  @ApiOkResponse({ type: AssistantChatResponseDto })
  chat(
    @Body() dto: AssistantChatDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AssistantChatResponseDto> {
    return this.assistantService.chat(user, dto);
  }
}
