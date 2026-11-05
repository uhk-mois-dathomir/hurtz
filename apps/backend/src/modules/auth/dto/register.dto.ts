import { ApiProperty, PickType } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';

import { LoginDto } from './login.dto';

export class RegisterDto extends PickType(LoginDto, ['email', 'password'] as const) {
  @ApiProperty({ example: 'Dominik Tuzil' })
  @IsString()
  @Length(2, 120)
  fullName!: string;
}
