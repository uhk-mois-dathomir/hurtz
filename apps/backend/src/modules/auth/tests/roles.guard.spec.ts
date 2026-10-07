import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { UserRole } from '../entities/user.entity';
import { RolesGuard } from '../guards/roles.guard';

function executionContextFor(role: UserRole) {
  return {
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({
      getRequest: () => ({
        authUser: {
          id: '11111111-1111-4111-8111-111111111111',
          fullName: 'User',
          email: 'user@example.com',
          role,
        },
      }),
    }),
  };
}

describe('RolesGuard', () => {
  it('allows an admin when ADMIN is required', () => {
    const reflector = {
      getAllAndOverride: () => [UserRole.ADMIN],
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);

    const allowed = guard.canActivate(
      executionContextFor(UserRole.ADMIN) as never,
    );

    assert.equal(allowed, true);
  });

  it('rejects a customer when ADMIN is required', () => {
    const reflector = {
      getAllAndOverride: () => [UserRole.ADMIN],
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);

    assert.throws(
      () => guard.canActivate(executionContextFor(UserRole.CUSTOMER) as never),
      ForbiddenException,
    );
  });
});
