import { ApiProperty } from '@nestjs/swagger';

import { User, UserRole } from '../entities/user.entity';

export class AuthUserResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  fullName!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ enum: UserRole })
  role!: UserRole;

  static fromEntity(this: void, user: User): AuthUserResponseDto {
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
    };
  }
}
