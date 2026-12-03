import { Transactional } from '@nestjs-cls/transactional';
import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { isUniqueViolation } from '../../../common/database/postgres-errors';
import { AuthUserResponseDto } from '../dto/auth-user-response.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { LoginDto } from '../dto/login.dto';
import { RegisterDto } from '../dto/register.dto';
import { AccountStatus, type User, UserRole } from '../entities/user.entity';
import { AuthSessionsRepository } from '../repositories/auth-sessions.repository';
import {
  UsersRepository,
  type CustomerAccount,
  type CustomerAccountFilter,
} from '../repositories/users.repository';
import { hashPassword, verifyPassword } from '../security/password-hash';
import { createSessionToken, hashSessionToken } from '../security/session-token';
import type { AuthenticatedUser } from '../types/authenticated-user';

export type { CustomerAccount } from '../repositories/users.repository';

export interface LoginResult {
  readonly user: AuthUserResponseDto;
  readonly sessionToken: string;
  readonly expiresAt: Date;
}

function emailExistsException(): ConflictException {
  return new ConflictException({
    message: 'An account with this email already exists.',
    code: 'AUTH_EMAIL_EXISTS',
  });
}

function invalidCredentialsException(): UnauthorizedException {
  return new UnauthorizedException({
    message: 'Invalid email or password.',
    code: 'AUTH_INVALID_CREDENTIALS',
  });
}

function sessionRequiredException(): UnauthorizedException {
  return new UnauthorizedException({
    message: 'Authentication is required',
    code: 'AUTH_SESSION_REQUIRED',
  });
}

function canUserSignIn(user: User): boolean {
  if (typeof user.canSignIn === 'function') return user.canSignIn();
  return (
    user.isActive &&
    (user.accountStatus ?? AccountStatus.ENABLED) === AccountStatus.ENABLED &&
    user.passwordHash !== null
  );
}

@Injectable()
export class AuthService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly sessionsRepository: AuthSessionsRepository,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<LoginResult> {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.usersRepository.findByEmail(email);
    if (existing !== null) {
      throw emailExistsException();
    }

    const passwordHash = await hashPassword(dto.password);

    try {
      return await this.registerAccount(dto, email, passwordHash);
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        throw emailExistsException();
      }
      throw error;
    }
  }

  async login(dto: LoginDto): Promise<LoginResult> {
    const candidate = await this.verifyEmailAndPassword(dto.email, dto.password);

    // Password work happens before acquiring a connection and row lock.
    // Reject credentials changed or revoked while verification was in progress.
    return this.issueLoginSession(candidate);
  }

  async authenticateCredentials(email: string, password: string): Promise<AuthenticatedUser> {
    return AuthUserResponseDto.fromEntity(await this.verifyEmailAndPassword(email, password));
  }

  async getActiveCredentialVersion(userId: string): Promise<number | null> {
    const user = await this.usersRepository.findById(userId);
    return user !== null && canUserSignIn(user) ? user.authVersion : null;
  }

  /**
   * Creates a customer record without online login credentials (walk-in or phone booking).
   * Never issues a session or OAuth grant, and never matches or reassigns an ADMIN account.
   */
  async createOfflineCustomer(input: {
    readonly fullName: string;
    readonly email: string;
  }): Promise<CustomerAccount> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.usersRepository.findByEmail(email);
    if (existing !== null) {
      throw this.offlineCustomerEmailConflict(existing);
    }

    try {
      const created = await this.usersRepository.create({
        fullName: input.fullName.trim(),
        email,
        passwordHash: null,
        role: UserRole.CUSTOMER,
        accountStatus: AccountStatus.PENDING,
      });
      return {
        id: created.id,
        fullName: created.fullName,
        email: created.email,
        role: created.role,
        isActive: created.isActive,
        accountStatus: created.accountStatus,
        createdAt: created.createdAt,
      };
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        const raced = await this.usersRepository.findByEmail(email);
        if (raced !== null) {
          throw this.offlineCustomerEmailConflict(raced);
        }
        throw emailExistsException();
      }
      throw error;
    }
  }

  /** Administrator directory of customer and administrator accounts. */
  findCustomerAccounts(filter: CustomerAccountFilter): Promise<CustomerAccount[]> {
    return this.usersRepository.findCustomers(filter);
  }

  countCustomerAccounts(query?: string, matchingUserIds?: readonly string[]): Promise<number> {
    return this.usersRepository.countCustomers(query, matchingUserIds);
  }

  findCustomerAccount(id: string): Promise<CustomerAccount | null> {
    return this.usersRepository.findCustomer(id);
  }

  async findActiveUser(
    userId: string,
    requiredAuthVersion?: number | null,
  ): Promise<AuthenticatedUser | null> {
    const user = await this.usersRepository.findById(userId);
    if (
      user === null ||
      !user.isActive ||
      (requiredAuthVersion !== undefined &&
        (!canUserSignIn(user) || user.authVersion !== requiredAuthVersion))
    ) {
      return null;
    }
    return AuthUserResponseDto.fromEntity(user);
  }

  getUserIdentities(
    ids: readonly string[],
  ): Promise<{ id: string; fullName: string; email: string }[]> {
    return this.usersRepository.findIdentities(ids);
  }

  async authenticate(sessionToken: string): Promise<AuthenticatedUser> {
    const tokenHash = hashSessionToken(sessionToken);
    const session = await this.sessionsRepository.findByTokenHash(tokenHash);

    if (
      session === null ||
      session.expiresAt.getTime() <= Date.now() ||
      !canUserSignIn(session.user)
    ) {
      if (session !== null) {
        await this.sessionsRepository.deleteByTokenHash(tokenHash);
      }
      throw sessionRequiredException();
    }

    return AuthUserResponseDto.fromEntity(session.user);
  }

  @Transactional()
  async changePassword(userId: string, dto: ChangePasswordDto): Promise<void> {
    const user = await this.usersRepository.findByIdForUpdate(userId);
    if (
      user === null ||
      !canUserSignIn(user) ||
      user.passwordHash === null ||
      !(await verifyPassword(dto.currentPassword, user.passwordHash))
    ) {
      throw new UnauthorizedException({
        message: 'Current password is incorrect.',
        code: 'AUTH_CURRENT_PASSWORD_INVALID',
      });
    }
    user.passwordHash = await hashPassword(dto.newPassword);
    user.authVersion = (user.authVersion ?? 0) + 1;
    user.updatedAt = new Date();
    await this.usersRepository.save(user);
    await this.sessionsRepository.deleteByUserId(user.id);
  }

  @Transactional()
  async logoutAll(userId: string): Promise<void> {
    const user = await this.usersRepository.findByIdForUpdate(userId);
    if (user === null || !canUserSignIn(user)) {
      throw sessionRequiredException();
    }
    user.authVersion = (user.authVersion ?? 0) + 1;
    user.updatedAt = new Date();
    await this.usersRepository.save(user);
    await this.sessionsRepository.deleteByUserId(userId);
  }

  async cleanupExpiredSessions(): Promise<number> {
    return this.sessionsRepository.deleteExpired(new Date());
  }

  async logout(sessionToken: string): Promise<void> {
    await this.sessionsRepository.deleteByTokenHash(hashSessionToken(sessionToken));
  }

  private offlineCustomerEmailConflict(existing: User): ConflictException {
    if (existing.role !== UserRole.CUSTOMER) {
      return emailExistsException();
    }
    return new ConflictException({
      message: 'A customer with this email already exists.',
      code: 'CUSTOMER_EMAIL_EXISTS',
      params: { existingUserId: existing.id },
    });
  }

  private async verifyEmailAndPassword(email: string, password: string): Promise<User> {
    const user = await this.usersRepository.findByEmail(email.trim().toLowerCase());
    if (
      user === null ||
      !canUserSignIn(user) ||
      user.passwordHash === null ||
      !(await verifyPassword(password, user.passwordHash))
    ) {
      throw invalidCredentialsException();
    }
    return user;
  }

  private async createLoginResult(user: User): Promise<LoginResult> {
    const sessionToken = createSessionToken();
    const lifetimeSeconds = this.config.getOrThrow<number>('AUTH_SESSION_TTL_SECONDS');
    const expiresAt = new Date(Date.now() + lifetimeSeconds * 1000);

    await this.sessionsRepository.create(user.id, hashSessionToken(sessionToken), expiresAt);

    return {
      user: AuthUserResponseDto.fromEntity(user),
      sessionToken,
      expiresAt,
    };
  }

  @Transactional()
  private async issueLoginSession(candidate: User): Promise<LoginResult> {
    const user = await this.usersRepository.findByIdForUpdate(candidate.id);
    if (
      user === null ||
      !canUserSignIn(user) ||
      user.passwordHash !== candidate.passwordHash ||
      user.authVersion !== candidate.authVersion
    ) {
      throw invalidCredentialsException();
    }
    return this.createLoginResult(user);
  }

  @Transactional()
  private async registerAccount(
    dto: RegisterDto,
    email: string,
    passwordHash: string,
  ): Promise<LoginResult> {
    const user = await this.usersRepository.create({
      fullName: dto.fullName.trim(),
      email,
      passwordHash,
      role: UserRole.CUSTOMER,
      accountStatus: AccountStatus.ENABLED,
    });

    return this.createLoginResult(user);
  }
}
