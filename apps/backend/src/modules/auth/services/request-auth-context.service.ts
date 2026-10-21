import { AsyncLocalStorage } from 'node:async_hooks';

import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';

import type { AuthenticatedUser } from '../types/authenticated-user';

interface RequestIdentity {
  readonly user: AuthenticatedUser;
  readonly scopes: ReadonlySet<string>;
}

@Injectable()
export class RequestAuthContextService {
  private readonly storage = new AsyncLocalStorage<RequestIdentity>();

  run<T>(
    user: AuthenticatedUser,
    callback: () => T,
    scopes: ReadonlySet<string> = new Set(['mcp:read', 'mcp:write']),
  ): T {
    return this.storage.run({ user, scopes }, callback);
  }

  getRequired(): AuthenticatedUser {
    const identity = this.storage.getStore();
    if (identity === undefined) throw new UnauthorizedException('Authentication is required');
    return identity.user;
  }

  requireScope(scope: string): void {
    const identity = this.storage.getStore();
    if (identity === undefined) throw new UnauthorizedException('Authentication is required');
    if (!identity.scopes.has(scope))
      throw new ForbiddenException('Insufficient MCP scope: ' + scope);
  }
}
