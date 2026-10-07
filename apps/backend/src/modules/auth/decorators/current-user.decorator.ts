import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';

import { AuthenticatedUser } from '../services/auth.service';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const request = context.switchToHttp().getRequest<Express.Request>();
    if (request.authUser === undefined) {
      throw new UnauthorizedException('Authentication is required');
    }
    return request.authUser;
  },
);
