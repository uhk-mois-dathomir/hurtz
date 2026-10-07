import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { RateLimit } from '../../../common/rate-limit/rate-limit.decorator';

import { CurrentUser } from '../decorators/current-user.decorator';
import { AuthUserResponseDto } from '../dto/auth-user-response.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { LoginDto } from '../dto/login.dto';
import { RegisterDto } from '../dto/register.dto';
import { AUTH_COOKIE_NAME, AuthGuard } from '../guards/auth.guard';
import { AuthService, type AuthenticatedUser } from '../services/auth.service';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Post('register')
  @RateLimit({ limit: 5, windowMs: 60_000, scope: 'auth-register' })
  @ApiCreatedResponse({ type: AuthUserResponseDto })
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthUserResponseDto> {
    const result = await this.authService.register(dto);
    this.setSessionCookie(response, result.sessionToken, result.expiresAt);
    return result.user;
  }

  @Post('login')
  @RateLimit({ limit: 10, windowMs: 60_000, scope: 'auth-login' })
  @HttpCode(200)
  @ApiOkResponse({ type: AuthUserResponseDto })
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthUserResponseDto> {
    const result = await this.authService.login(dto);
    this.setSessionCookie(response, result.sessionToken, result.expiresAt);
    return result.user;
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const token = this.readSessionCookie(request);
    if (token !== null) {
      await this.authService.logout(token);
    }
    response.clearCookie(AUTH_COOKIE_NAME, this.cookieOptions());
  }

  @Post('change-password')
  @UseGuards(AuthGuard)
  @ApiCookieAuth('hurtz-session')
  @HttpCode(204)
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authService.changePassword(user.id, dto);
    response.clearCookie(AUTH_COOKIE_NAME, this.cookieOptions());
  }

  @Post('logout-all')
  @UseGuards(AuthGuard)
  @ApiCookieAuth('hurtz-session')
  @HttpCode(204)
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authService.logoutAll(user.id);
    response.clearCookie(AUTH_COOKIE_NAME, this.cookieOptions());
  }

  @Get('me')
  @UseGuards(AuthGuard)
  @ApiCookieAuth('hurtz-session')
  @ApiOkResponse({ type: AuthUserResponseDto })
  me(@Req() request: Request): AuthUserResponseDto {
    if (request.authUser === undefined) {
      throw new Error('AuthGuard did not attach an authenticated user');
    }
    return request.authUser;
  }

  private setSessionCookie(
    response: Response,
    token: string,
    expiresAt: Date,
  ): void {
    response.cookie(AUTH_COOKIE_NAME, token, {
      ...this.cookieOptions(),
      expires: expiresAt,
    });
  }

  private cookieOptions() {
    return {
      httpOnly: true,
      secure: this.config.getOrThrow<boolean>('AUTH_COOKIE_SECURE'),
      sameSite: 'strict' as const,
      path: '/',
    };
  }

  private readSessionCookie(request: Request): string | null {
    const cookieHeader = request.headers.cookie;
    if (cookieHeader === undefined) {
      return null;
    }

    for (const pair of cookieHeader.split(';')) {
      const [name, ...value] = pair.trim().split('=');
      if (name === AUTH_COOKIE_NAME) {
        try {
          return decodeURIComponent(value.join('='));
        } catch {
          return null;
        }
      }
    }

    return null;
  }
}
