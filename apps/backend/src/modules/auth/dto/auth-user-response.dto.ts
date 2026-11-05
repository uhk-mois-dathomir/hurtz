import type { User, UserRole } from '../entities/user.entity';

export class AuthUserResponseDto {
  id!: string;

  fullName!: string;

  email!: string;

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
