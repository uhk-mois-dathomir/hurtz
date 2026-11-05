import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';

import type { Request } from 'express';

import { readSessionCookie } from '../security/session-cookie';
import { AuthService } from '../services/auth.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const token = readSessionCookie(request.headers.cookie);

    if (token === null || token === '') {
      throw new UnauthorizedException('Authentication is required');
    }

    request.authUser = await this.authService.authenticate(token);
    return true;
  }
}
