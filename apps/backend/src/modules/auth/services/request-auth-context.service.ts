import { AsyncLocalStorage } from 'node:async_hooks';

import { Injectable, UnauthorizedException } from '@nestjs/common';

import type { AuthenticatedUser } from '../types/authenticated-user';

@Injectable()
export class RequestAuthContextService {
  private readonly storage = new AsyncLocalStorage<AuthenticatedUser>();

  run<T>(user: AuthenticatedUser, callback: () => T): T {
    return this.storage.run(user, callback);
  }

  getRequired(): AuthenticatedUser {
    const user = this.storage.getStore();
    if (user === undefined) {
      throw new UnauthorizedException('Authentication is required');
    }
    return user;
  }
}
