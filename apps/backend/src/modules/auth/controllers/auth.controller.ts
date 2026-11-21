import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';

import { SWAGGER_SESSION_SECURITY_SCHEME } from '../../../openapi/swagger-document';
import { CurrentUser } from '../decorators/current-user.decorator';
import { AuthUserResponseDto } from '../dto/auth-user-response.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { LoginDto } from '../dto/login.dto';
import { RegisterDto } from '../dto/register.dto';
import { AuthGuard } from '../guards/auth.guard';
import {
  AUTH_COOKIE_NAME,
  buildSessionCookieOptions,
  readSessionCookie,
} from '../security/session-cookie';
import { AuthService } from '../services/auth.service';
import type { AuthenticatedUser } from '../types/authenticated-user';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Post('register')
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
    const token = readSessionCookie(request.headers.cookie);
    if (token !== null) {
      await this.authService.logout(token);
    }
    response.clearCookie(AUTH_COOKIE_NAME, this.cookieOptions());
  }

  @Post('change-password')
  @UseGuards(AuthGuard)
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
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
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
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
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @ApiOkResponse({ type: AuthUserResponseDto })
  me(@CurrentUser() user: AuthenticatedUser): AuthUserResponseDto {
    return user;
  }

  private setSessionCookie(response: Response, token: string, expiresAt: Date): void {
    response.cookie(AUTH_COOKIE_NAME, token, this.cookieOptions(expiresAt));
  }

  private cookieOptions(expires?: Date): CookieOptions {
    return buildSessionCookieOptions(
      this.config.getOrThrow<boolean>('AUTH_COOKIE_SECURE'),
      expires,
    );
  }
}
