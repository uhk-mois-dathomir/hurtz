import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { AuthService } from '../services/auth.service';

export const AUTH_COOKIE_NAME = 'hurtz_session';

function readCookie(cookieHeader: string | undefined, name: string): string | null {
  if (cookieHeader === undefined) {
    return null;
  }

  for (const pair of cookieHeader.split(';')) {
    const [rawName, ...rawValue] = pair.trim().split('=');
    if (rawName === name) {
      return decodeURIComponent(rawValue.join('='));
    }
  }

  return null;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Express.Request>();
    const token = readCookie(request.headers.cookie, AUTH_COOKIE_NAME);

    if (token === null || token === '') {
      throw new UnauthorizedException('Authentication is required');
    }

    request.authUser = await this.authService.authenticate(token);
    return true;
  }
}
