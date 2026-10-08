import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../modules/auth/decorators/current-user.decorator';
import { AuthGuard } from '../../modules/auth/guards/auth.guard';
import type { AuthenticatedUser } from '../../modules/auth/types/authenticated-user';
import { AssistantChatDto } from '../dto/assistant-chat.dto';
import { ResolveAssistantActionDto } from '../dto/resolve-assistant-action.dto';
import { AssistantChatResponseDto } from '../dto/assistant-chat-response.dto';
import { AssistantService } from '../services/assistant.service';

@ApiTags('assistant')
@ApiCookieAuth('hurtz-session')
@UseGuards(AuthGuard)
@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistantService: AssistantService) {}

  @Get('actions')
  listActions(@CurrentUser() user: AuthenticatedUser) {
    return this.assistantService.listActions(user.id);
  }

  @Get('actions/:id')
  getAction(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.assistantService.getAction(user.id, id);
  }

  @Post('actions/:id/resolve')
  resolveAction(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveAssistantActionDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ status: string; result: string | null }> {
    return this.assistantService.resolveAction(user, id, dto.approved);
  }

  @Post('chat')
  @ApiOkResponse({ type: AssistantChatResponseDto })
  chat(
    @Body() dto: AssistantChatDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AssistantChatResponseDto> {
    return this.assistantService.chat(user, dto);
  }
}
