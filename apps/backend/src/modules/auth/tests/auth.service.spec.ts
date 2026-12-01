import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import { AccountStatus, UserRole } from '../entities/user.entity';
import { AuthSessionsRepository } from '../repositories/auth-sessions.repository';
import { UsersRepository } from '../repositories/users.repository';
import { hashPassword } from '../security/password-hash';
import { AuthService } from '../services/auth.service';

describe('AuthService', () => {
  it('registers a customer and creates a server-side session', async () => {
    let createdRole: UserRole | undefined;
    let storedTokenHash: string | undefined;
    const manager = {};
    const steps: string[] = [];

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (callback: (manager: object) => Promise<unknown>) => {
              steps.push('begin');
              const result = await callback(manager);
              steps.push('commit');
              return result;
            },
          }),
        },
        {
          provide: UsersRepository,
          useValue: {
            findByEmail: async () => null,
            create: async (input: {
              fullName: string;
              email: string;
              passwordHash: string;
              role: UserRole;
            }) => {
              createdRole = input.role;
              steps.push('create-user');
              return {
                id: '11111111-1111-4111-8111-111111111111',
                fullName: input.fullName,
                email: input.email,
                passwordHash: input.passwordHash,
                role: input.role,
                isActive: true,
                createdAt: new Date(),
                updatedAt: new Date(),
              };
            },
          },
        },
        {
          provide: AuthSessionsRepository,
          useValue: {
            deleteExpired: async () => {
              throw new Error('Session cleanup must run only in maintenance');
            },
            create: async (_userId: string, tokenHash: string, expiresAt: Date) => {
              assert.ok(expiresAt > new Date());
              storedTokenHash = tokenHash;
              steps.push('create-session');
            },
          },
        },
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: () => 3600,
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(AuthService);
    const result = await service.register({
      fullName: ' Test User ',
      email: ' TEST@example.com ',
      password: 'long-enough-password',
    });

    assert.equal(createdRole, UserRole.CUSTOMER);
    assert.equal(result.user.email, 'test@example.com');
    assert.equal(result.user.fullName, 'Test User');
    assert.equal(storedTokenHash?.length, 64);
    assert.notEqual(result.sessionToken, storedTokenHash);
    assert.deepEqual(steps, ['begin', 'create-user', 'create-session', 'commit']);
  });

  it('rejects an invalid password without creating a session', async () => {
    const passwordHash = await hashPassword('correct-password');
    let sessionCreated = false;

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async () => {
              throw new Error('Invalid credentials must not open a transaction');
            },
          }),
        },
        {
          provide: UsersRepository,
          useValue: {
            findByEmail: async () => ({
              id: '11111111-1111-4111-8111-111111111111',
              isActive: true,
              passwordHash,
            }),
            findByIdForUpdate: async () => ({
              id: '11111111-1111-4111-8111-111111111111',
              fullName: 'Test User',
              email: 'test@example.com',
              passwordHash,
              role: UserRole.CUSTOMER,
              isActive: true,
              createdAt: new Date(),
              updatedAt: new Date(),
            }),
          },
        },
        {
          provide: AuthSessionsRepository,
          useValue: {
            create: async () => {
              sessionCreated = true;
            },
          },
        },
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: () => 3600,
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(AuthService);

    await assert.rejects(
      () =>
        service.login({
          email: 'test@example.com',
          password: 'wrong-password',
        }),
      UnauthorizedException,
    );
    assert.equal(sessionCreated, false);
  });

  it('rejects and removes an expired session', async () => {
    let deleted = false;

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: TransactionHost, useValue: createTestTransactionHost({}) },
        { provide: UsersRepository, useValue: {} },
        {
          provide: AuthSessionsRepository,
          useValue: {
            findByTokenHash: async () => ({
              id: '22222222-2222-4222-8222-222222222222',
              userId: '11111111-1111-4111-8111-111111111111',
              tokenHash: 'a'.repeat(64),
              expiresAt: new Date(Date.now() - 1000),
              createdAt: new Date(),
              user: {
                id: '11111111-1111-4111-8111-111111111111',
                fullName: 'Test User',
                email: 'test@example.com',
                passwordHash: 'unused',
                role: UserRole.CUSTOMER,
                isActive: true,
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            }),
            deleteByTokenHash: async () => {
              deleted = true;
            },
          },
        },
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: () => 3600,
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(AuthService);

    await assert.rejects(
      () => service.authenticate('expired-session-token'),
      UnauthorizedException,
    );
    assert.equal(deleted, true);
  });
});

describe('atomic login session creation', () => {
  it('rejects a password changed between verification and acquiring the lock', async () => {
    const oldHash = await hashPassword('old-valid-password');
    const updatedHash = await hashPassword('updated-password');
    const user = {
      id: '11111111-1111-4111-8111-111111111111',
      fullName: 'Test User',
      email: 'test@example.com',
      passwordHash: updatedHash,
      role: UserRole.CUSTOMER,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const manager = {};
    const events: string[] = [];
    let created = false;
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: ConfigService, useValue: { getOrThrow: () => 3600 } },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (callback: (manager: object) => Promise<unknown>) => {
              events.push('begin');
              try {
                return await callback(manager);
              } finally {
                events.push('end');
              }
            },
          }),
        },
        {
          provide: UsersRepository,
          useValue: {
            findByEmail: async () => ({ ...user, passwordHash: oldHash }),
            findByIdForUpdate: async (id: string) => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              assert.equal(id, user.id);
              events.push('lock');
              return user;
            },
          },
        },
        {
          provide: AuthSessionsRepository,
          useValue: {
            deleteExpired: async () => {
              throw new Error('Session cleanup must run only in maintenance');
            },
            create: async () => {
              created = true;
            },
          },
        },
      ],
    }).compile();

    await assert.rejects(
      () =>
        moduleRef.get(AuthService).login({
          email: 'test@example.com',
          password: 'old-valid-password',
        }),
      UnauthorizedException,
    );
    assert.deepEqual(events, ['begin', 'lock', 'end']);
    assert.equal(created, false);
  });

  it('passes the locked transaction manager to session creation', async () => {
    const passwordHash = await hashPassword('correct-password');
    const user = {
      id: '11111111-1111-4111-8111-111111111111',
      fullName: 'Test User',
      email: 'test@example.com',
      passwordHash,
      role: UserRole.CUSTOMER,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const manager = {};
    let savedWithinTransaction = false;
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: ConfigService, useValue: { getOrThrow: () => 3600 } },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (callback: (manager: object) => Promise<unknown>) =>
              callback(manager),
          }),
        },
        {
          provide: UsersRepository,
          useValue: {
            findByEmail: async () => user,
            findByIdForUpdate: async () => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              return user;
            },
          },
        },
        {
          provide: AuthSessionsRepository,
          useValue: {
            deleteExpired: async () => {
              throw new Error('Session cleanup must run only in maintenance');
            },
            create: async () => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              savedWithinTransaction = true;
            },
          },
        },
      ],
    }).compile();
    const result = await moduleRef.get(AuthService).login({
      email: 'test@example.com',
      password: 'correct-password',
    });
    assert.equal(result.user.email, user.email);
    assert.equal(savedWithinTransaction, true);
  });
});

describe('atomic password change', () => {
  it('locks user and revokes sessions in one transaction', async () => {
    const oldHash = await hashPassword('old-valid-password');
    const user = {
      id: '11111111-1111-4111-8111-111111111111',
      isActive: true,
      passwordHash: oldHash,
      updatedAt: new Date(),
    };
    const manager = {};
    const events: string[] = [];
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: ConfigService, useValue: {} },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (callback: (manager: object) => Promise<void>) => {
              events.push('begin');
              await callback(manager);
              events.push('commit');
            },
          }),
        },
        {
          provide: UsersRepository,
          useValue: {
            findByIdForUpdate: async () => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              events.push('lock');
              return user;
            },
            save: async () => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              events.push('save');
            },
          },
        },
        {
          provide: AuthSessionsRepository,
          useValue: {
            deleteByUserId: async () => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              events.push('revoke');
            },
          },
        },
      ],
    }).compile();
    await moduleRef.get(AuthService).changePassword(user.id, {
      currentPassword: 'old-valid-password',
      newPassword: 'new-valid-password',
    });
    assert.deepEqual(events, ['begin', 'lock', 'save', 'revoke', 'commit']);
    assert.notEqual(user.passwordHash, oldHash);
    assert.equal((user as { authVersion?: number }).authVersion, 1);
  });

  it('does not revoke sessions when old password verification fails', async () => {
    const oldHash = await hashPassword('old-valid-password');
    let revoked = false;
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: ConfigService, useValue: {} },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (callback: (manager: object) => Promise<void>) => callback({}),
          }),
        },
        {
          provide: UsersRepository,
          useValue: {
            findByIdForUpdate: async () => ({
              id: '11111111-1111-4111-8111-111111111111',
              isActive: true,
              passwordHash: oldHash,
            }),
          },
        },
        {
          provide: AuthSessionsRepository,
          useValue: {
            deleteByUserId: async () => {
              revoked = true;
            },
          },
        },
      ],
    }).compile();
    await assert.rejects(
      () =>
        moduleRef.get(AuthService).changePassword('11111111-1111-4111-8111-111111111111', {
          currentPassword: 'incorrect-password',
          newPassword: 'new-valid-password',
        }),
      UnauthorizedException,
    );
    assert.equal(revoked, false);
  });
});

describe('registration rollback and logout-all serialization', () => {
  it('rolls back registration if its session cannot be persisted', async () => {
    const manager = {};
    const events: string[] = [];
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (callback: (manager: object) => Promise<unknown>) => {
              events.push('begin');
              try {
                const result = await callback(manager);
                events.push('commit');
                return result;
              } catch (error: unknown) {
                events.push('rollback');
                throw error;
              }
            },
          }),
        },
        {
          provide: UsersRepository,
          useValue: {
            findByEmail: async () => null,
            create: async () => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              events.push('create-user');
              return {
                id: '11111111-1111-4111-8111-111111111111',
                fullName: 'Test User',
                email: 'test@example.com',
                passwordHash: 'hashed',
                role: UserRole.CUSTOMER,
                isActive: true,
                createdAt: new Date(),
                updatedAt: new Date(),
              };
            },
          },
        },
        {
          provide: AuthSessionsRepository,
          useValue: {
            deleteExpired: async () => {
              throw new Error('Session cleanup must run only in maintenance');
            },
            create: async () => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              events.push('create-session');
              throw new Error('session insert failed');
            },
          },
        },
        { provide: ConfigService, useValue: { getOrThrow: () => 3600 } },
      ],
    }).compile();

    await assert.rejects(
      () =>
        moduleRef.get(AuthService).register({
          fullName: 'Test User',
          email: 'test@example.com',
          password: 'long-enough-password',
        }),
      /session insert failed/,
    );
    assert.deepEqual(events, ['begin', 'create-user', 'create-session', 'rollback']);
  });

  it('locks the user and revokes all sessions in the same transaction', async () => {
    const manager = {};
    const events: string[] = [];
    const userId = '11111111-1111-4111-8111-111111111111';
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (callback: (manager: object) => Promise<void>) => {
              events.push('begin');
              await callback(manager);
              events.push('commit');
            },
          }),
        },
        {
          provide: UsersRepository,
          useValue: {
            findByIdForUpdate: async (id: string) => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              assert.equal(id, userId);
              events.push('lock');
              return { id: userId, isActive: true, authVersion: 0 };
            },
            save: async (user: { authVersion: number }) => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              assert.equal(user.authVersion, 1);
              events.push('save');
            },
          },
        },
        {
          provide: AuthSessionsRepository,
          useValue: {
            deleteByUserId: async (id: string) => {
              assert.equal(id, userId);
              assert.equal(TransactionHost.getInstance().tx, manager);
              events.push('revoke');
            },
          },
        },
        { provide: ConfigService, useValue: {} },
      ],
    }).compile();

    await moduleRef.get(AuthService).logoutAll(userId);
    assert.deepEqual(events, ['begin', 'lock', 'save', 'revoke', 'commit']);
  });
});

describe('credential revocation during login', () => {
  it('rejects login if logout-all changes the credential version while verification runs', async () => {
    const passwordHash = await hashPassword('correct-password');
    const candidate = { id: 'user', isActive: true, passwordHash, authVersion: 0 };
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: ConfigService, useValue: {} },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (run: (manager: object) => Promise<unknown>) => run({}),
          }),
        },
        {
          provide: UsersRepository,
          useValue: {
            findByEmail: async () => candidate,
            findByIdForUpdate: async () => ({ ...candidate, authVersion: 1 }),
          },
        },
        {
          provide: AuthSessionsRepository,
          useValue: {
            create: async () => {
              throw new Error('Revoked credentials must not issue sessions');
            },
          },
        },
      ],
    }).compile();
    await assert.rejects(
      () =>
        module.get(AuthService).login({ email: 'test@example.com', password: 'correct-password' }),
      UnauthorizedException,
    );
    await module.close();
  });

  it('creates an offline PENDING customer without password and refuses login or OAuth credential version', async () => {
    const stored: {
      id: string;
      fullName: string;
      email: string;
      passwordHash: string | null;
      role: UserRole;
      accountStatus: AccountStatus;
      isActive: boolean;
      authVersion: number;
      createdAt: Date;
    }[] = [];

    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: ConfigService, useValue: {} },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (run: (manager: object) => Promise<unknown>) => run({}),
          }),
        },
        {
          provide: UsersRepository,
          useValue: {
            findByEmail: async (email: string) => stored.find((u) => u.email === email) ?? null,
            findById: async (id: string) => stored.find((u) => u.id === id) ?? null,
            create: async (input: {
              fullName: string;
              email: string;
              passwordHash: string | null;
              role: UserRole;
              accountStatus: AccountStatus;
            }) => {
              const user = {
                id: '99999999-9999-4999-8999-999999999999',
                ...input,
                isActive: true,
                authVersion: 0,
                createdAt: new Date(),
              };
              stored.push(user);
              return user;
            },
          },
        },
        {
          provide: AuthSessionsRepository,
          useValue: {
            create: async () => {
              throw new Error('Offline customer must never receive a login session');
            },
          },
        },
      ],
    }).compile();

    const service = module.get(AuthService);
    const created = await service.createOfflineCustomer({
      fullName: '  Walk In  ',
      email: ' Walk.In@Example.com ',
    });
    assert.equal(created.email, 'walk.in@example.com');
    assert.equal(created.accountStatus, AccountStatus.PENDING);

    // Offline customer cannot sign in or obtain OAuth credential version.
    await assert.rejects(
      () => service.login({ email: 'walk.in@example.com', password: 'any-password' }),
      UnauthorizedException,
    );
    assert.equal(await service.getActiveCredentialVersion(created.id), null);
    // Active customer lookup for admin reservation/profile works, while token version check fails.
    assert.notEqual(await service.findActiveUser(created.id), null);
    assert.equal(await service.findActiveUser(created.id, 0), null);

    // Duplicate customer email returns CUSTOMER_EMAIL_EXISTS; registration cannot hijack it.
    await assert.rejects(
      () =>
        service.createOfflineCustomer({
          fullName: 'Duplicate',
          email: 'walk.in@example.com',
        }),
      ConflictException,
    );
    await assert.rejects(
      () =>
        service.register({
          fullName: 'Hijack',
          email: 'walk.in@example.com',
          password: 'long-enough-password',
        }),
      ConflictException,
    );

    await module.close();
  });
});
