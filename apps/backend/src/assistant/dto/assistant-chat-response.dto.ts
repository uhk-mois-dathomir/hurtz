import { ApiProperty } from '@nestjs/swagger';

export class AssistantChatResponseDto {
  @ApiProperty({ format: 'uuid' })
  conversationId!: string;

  @ApiProperty()
  message!: string;
}
