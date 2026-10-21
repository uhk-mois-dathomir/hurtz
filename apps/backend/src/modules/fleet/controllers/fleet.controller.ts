import { MAX_PAGE } from '../../../common/dto/pagination';
import { ApiPaginatedResponse } from '../../../common/dto/api-paginated-response.decorator';
import { PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { FleetVehicleResponseDto } from '../../vehicles/dto/fleet-vehicle-response.dto';
import { VehicleEventResponseDto } from '../../vehicles/dto/vehicle-event-response.dto';
import { CreateFleetVehicleDto } from '../dto/create-fleet-vehicle.dto';
import { FleetVehiclesQueryDto } from '../dto/fleet-vehicles-query.dto';
import { UpdateFleetVehicleDto } from '../dto/update-fleet-vehicle.dto';
import { FleetService } from '../services/fleet.service';

@ApiTags('fleet')
@ApiCookieAuth('hurtz-session')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('fleet')
export class FleetController {
  constructor(private readonly fleetService: FleetService) {}

  @Get()
  @ApiPaginatedResponse(FleetVehicleResponseDto)
  list(
    @Query() query: FleetVehiclesQueryDto,
  ): Promise<PaginatedResponseDto<FleetVehicleResponseDto>> {
    return this.fleetService.listPage(query);
  }

  @Get(':id')
  @ApiOkResponse({ type: FleetVehicleResponseDto })
  getById(@Param('id', ParseUUIDPipe) id: string): Promise<FleetVehicleResponseDto> {
    return this.fleetService.getById(id);
  }

  @Get(':id/history')
  @ApiPaginatedResponse(VehicleEventResponseDto)
  history(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('page') pageValue?: string,
    @Query('limit') limitValue?: string,
  ): Promise<PaginatedResponseDto<VehicleEventResponseDto>> {
    const page = pageValue === undefined ? 1 : Number(pageValue);
    const limit = limitValue === undefined ? 100 : Number(limitValue);
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > MAX_PAGE ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      throw new BadRequestException('Invalid vehicle history pagination');
    }
    return this.fleetService.historyPage(id, page, limit);
  }

  @Post()
  @ApiCreatedResponse({ type: FleetVehicleResponseDto })
  create(
    @Body() dto: CreateFleetVehicleDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<FleetVehicleResponseDto> {
    return this.fleetService.create(dto, user.id);
  }

  @Patch(':id')
  @ApiOkResponse({ type: FleetVehicleResponseDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFleetVehicleDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<FleetVehicleResponseDto> {
    return this.fleetService.update(id, dto, user.id);
  }
}
