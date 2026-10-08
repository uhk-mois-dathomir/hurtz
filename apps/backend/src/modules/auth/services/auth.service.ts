import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, QueryFailedError, type EntityManager } from 'typeorm';

import { AuthUserResponseDto } from '../dto/auth-user-response.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { LoginDto } from '../dto/login.dto';
import { RegisterDto } from '../dto/register.dto';
import { UserRole } from '../entities/user.entity';
import { AuthSessionsRepository } from '../repositories/auth-sessions.repository';
import { UsersRepository } from '../repositories/users.repository';
import { hashPassword, verifyPassword } from '../security/password-hash';
import { createSessionToken, hashSessionToken } from '../security/session-token';
import type { AuthenticatedUser } from '../types/authenticated-user';

const UNIQUE_VIOLATION_SQLSTATE = '23505';

function hasDatabaseErrorCode(error: unknown, code: string): boolean {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }

  const driverError: unknown = error.driverError;
  return (
    typeof driverError === 'object' &&
    driverError !== null &&
    'code' in driverError &&
    driverError.code === code
  );
}

export interface LoginResult {
  readonly user: AuthUserResponseDto;
  readonly sessionToken: string;
  readonly expiresAt: Date;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly sessionsRepository: AuthSessionsRepository,
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
  ) {}

  async register(dto: RegisterDto): Promise<LoginResult> {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.usersRepository.findByEmail(email);
    if (existing !== null) {
      throw new ConflictException('Account with this e-mail already exists');
    }

    const passwordHash = await hashPassword(dto.password);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const user = await this.usersRepository.create({
          fullName: dto.fullName.trim(),
          email,
          passwordHash,
          role: UserRole.CUSTOMER,
        }, manager);

        return this.createLoginResult(user, manager);
      });
    } catch (error: unknown) {
      if (hasDatabaseErrorCode(error, UNIQUE_VIOLATION_SQLSTATE)) {
        throw new ConflictException('Account with this e-mail already exists');
      }
      throw error;
    }
  }

  async login(dto: LoginDto): Promise<LoginResult> {
    const email = dto.email.trim().toLowerCase();
    const candidate = await this.usersRepository.findByEmail(email);
    if (candidate === null || !candidate.isActive) {
      throw new UnauthorizedException('Invalid e-mail or password');
    }

    // Serialize session creation with password changes and session revocation.
    // Re-read the password while holding the user row lock, never trust the
    // possibly stale user data fetched before acquiring it.
    return this.dataSource.transaction(async (manager) => {
      const user = await this.usersRepository.findByIdForUpdate(manager, candidate.id);
      if (
        user === null ||
        !user.isActive ||
        !(await verifyPassword(dto.password, user.passwordHash))
      ) {
        throw new UnauthorizedException('Invalid e-mail or password');
      }
      return this.createLoginResult(user, manager);
    });
  }

  async authenticateCredentials(email: string, password: string): Promise<AuthenticatedUser> {
    const user = await this.usersRepository.findByEmail(email.trim().toLowerCase());
    if (user === null || !user.isActive || !(await verifyPassword(password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid e-mail or password');
    }
    return { id: user.id, email: user.email, fullName: user.fullName, role: user.role };
  }

  async getActiveCredentialVersion(userId: string): Promise<number | null> {
    const user = await this.usersRepository.findById(userId);
    return user !== null && user.isActive ? user.authVersion : null;
  }

  async findActiveUser(userId: string): Promise<AuthenticatedUser | null> {
    const user = await this.usersRepository.findById(userId);
    if (user === null || !user.isActive) return null;
    return { id: user.id, email: user.email, fullName: user.fullName, role: user.role };
  }

  async authenticate(sessionToken: string): Promise<AuthenticatedUser> {
    const tokenHash = hashSessionToken(sessionToken);
    const session = await this.sessionsRepository.findByTokenHash(tokenHash);

    if (
      session === null ||
      session.expiresAt.getTime() <= Date.now() ||
      !session.user.isActive
    ) {
      if (session !== null) {
        await this.sessionsRepository.deleteByTokenHash(tokenHash);
      }
      throw new UnauthorizedException('Authentication is required');
    }

    return {
      id: session.user.id,
      fullName: session.user.fullName,
      email: session.user.email,
      role: session.user.role,
    };
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const user = await this.usersRepository.findByIdForUpdate(manager, userId);
      if (
        user === null ||
        !user.isActive ||
        !(await verifyPassword(dto.currentPassword, user.passwordHash))
      ) {
        throw new UnauthorizedException('Current password is invalid');
      }
      user.passwordHash = await hashPassword(dto.newPassword);
      user.authVersion = (user.authVersion ?? 0) + 1;
      user.updatedAt = new Date();
      await this.usersRepository.save(user, manager);
      await this.sessionsRepository.deleteByUserId(user.id, manager);
    });
  }

  async logoutAll(userId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      // Serialize revocation with login session issuance and password changes.
      const user = await this.usersRepository.findByIdForUpdate(manager, userId);
      if (user === null || !user.isActive) {
        throw new UnauthorizedException('Authentication is required');
      }
      user.authVersion = (user.authVersion ?? 0) + 1;
      user.updatedAt = new Date();
      await this.usersRepository.save(user, manager);
      await this.sessionsRepository.deleteByUserId(userId, manager);
    });
  }

  async cleanupExpiredSessions(): Promise<number> {
    return this.sessionsRepository.deleteExpired(new Date());
  }

  async logout(sessionToken: string): Promise<void> {
    await this.sessionsRepository.deleteByTokenHash(
      hashSessionToken(sessionToken),
    );
  }

  private async createLoginResult(
    user: Awaited<ReturnType<UsersRepository['create']>>,
    manager?: EntityManager,
  ): Promise<LoginResult> {
    await this.cleanupExpiredSessions();

    const sessionToken = createSessionToken();
    const lifetimeSeconds = this.config.getOrThrow<number>(
      'AUTH_SESSION_TTL_SECONDS',
    );
    const expiresAt = new Date(Date.now() + lifetimeSeconds * 1000);

    await this.sessionsRepository.create(
      user.id,
      hashSessionToken(sessionToken),
      expiresAt,
      manager,
    );

    return {
      user: AuthUserResponseDto.fromEntity(user),
      sessionToken,
      expiresAt,
    };
  }
}
