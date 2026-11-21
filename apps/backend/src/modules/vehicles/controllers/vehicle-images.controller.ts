import { Body, Controller, Get, Param, ParseUUIDPipe, Put, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { SWAGGER_SESSION_SECURITY_SCHEME } from '../../../openapi/swagger-document';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { ReplaceVehicleImagesDto, VehicleImageResponseDto } from '../dto/vehicle-images.dto';
import { VehicleImagesService } from '../services/vehicle-images.service';

@ApiTags('vehicles')
@Controller('vehicles')
export class PublicVehicleImagesController {
  constructor(private readonly images: VehicleImagesService) {}

  @Get(':id/images')
  @ApiOkResponse({ type: VehicleImageResponseDto, isArray: true })
  list(@Param('id', ParseUUIDPipe) id: string): Promise<VehicleImageResponseDto[]> {
    return this.images.list(id);
  }
}

@ApiTags('fleet')
@ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('fleet')
export class FleetVehicleImagesController {
  constructor(private readonly images: VehicleImagesService) {}

  @Get(':id/images')
  @ApiOkResponse({ type: VehicleImageResponseDto, isArray: true })
  list(@Param('id', ParseUUIDPipe) id: string): Promise<VehicleImageResponseDto[]> {
    return this.images.list(id, true);
  }

  @Put(':id/images')
  @ApiOkResponse({ type: VehicleImageResponseDto, isArray: true })
  replace(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ReplaceVehicleImagesDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<VehicleImageResponseDto[]> {
    return this.images.replace(id, input, user.id);
  }
}
