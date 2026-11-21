import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';

import { SWAGGER_SESSION_SECURITY_SCHEME } from '../../../openapi/swagger-document';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { AuthGuard } from '../../auth/guards/auth.guard';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { OAuthService } from '../services/oauth.service';

class ConnectedAppResponseDto {
  @ApiProperty()
  clientId!: string;

  @ApiProperty()
  clientName!: string;
}

@ApiTags('auth')
@ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
@UseGuards(AuthGuard)
@Controller('auth/connected-apps')
export class ConnectedAppsController {
  constructor(private readonly oauthService: OAuthService) {}

  @Get()
  @ApiOkResponse({ type: ConnectedAppResponseDto, isArray: true })
  list(@CurrentUser() user: AuthenticatedUser): Promise<readonly ConnectedAppResponseDto[]> {
    return this.oauthService.listConnectedApps(user.id);
  }

  @Delete(':clientId')
  @HttpCode(204)
  async disconnect(
    @CurrentUser() user: AuthenticatedUser,
    @Param('clientId', ParseUUIDPipe) clientId: string,
  ): Promise<void> {
    await this.oauthService.revokeConnectedApp(user.id, clientId);
  }
}
