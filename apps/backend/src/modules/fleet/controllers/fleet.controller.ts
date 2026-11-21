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

import { ApiPaginatedResponse } from '../../../common/dto/api-paginated-response.decorator';
import type { PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { DEFAULT_PAGE, MAX_PAGE, MAX_PAGE_LIMIT } from '../../../common/dto/pagination';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { FleetVehicleResponseDto } from '../../vehicles/dto/fleet-vehicle-response.dto';
import { VehicleEventResponseDto } from '../../vehicles/dto/vehicle-event-response.dto';
import { CreateFleetVehicleDto } from '../dto/create-fleet-vehicle.dto';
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
  list(@Query() query: PaginationQueryDto): Promise<PaginatedResponseDto<FleetVehicleResponseDto>> {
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
    const page = pageValue === undefined ? DEFAULT_PAGE : Number(pageValue);
    const limit = limitValue === undefined ? MAX_PAGE_LIMIT : Number(limitValue);
    if (
      !Number.isInteger(page) ||
      page < DEFAULT_PAGE ||
      page > MAX_PAGE ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > MAX_PAGE_LIMIT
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
