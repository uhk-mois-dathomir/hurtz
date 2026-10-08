import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class ResolveAssistantActionDto {
  @ApiProperty()
  @IsBoolean()
  approved!: boolean;
}
