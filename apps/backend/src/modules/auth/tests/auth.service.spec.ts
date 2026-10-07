import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import { UserRole } from '../entities/user.entity';
import { AuthSessionsRepository } from '../repositories/auth-sessions.repository';
import { UsersRepository } from '../repositories/users.repository';
import { hashPassword } from '../security/password-hash';
import { AuthService } from '../services/auth.service';

describe('AuthService', () => {
  it('registers a customer and creates a server-side session', async () => {
    let createdRole: UserRole | undefined;
    let storedTokenHash: string | undefined;

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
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
            deleteExpired: async () => 0,
            create: async (
              _userId: string,
              tokenHash: string,
              _expiresAt: Date,
            ) => {
              storedTokenHash = tokenHash;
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
  });

  it('rejects an invalid password without creating a session', async () => {
    const passwordHash = await hashPassword('correct-password');
    let sessionCreated = false;

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: UsersRepository,
          useValue: {
            findByEmail: async () => ({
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
