import { FleetCalendarQueryDto } from '../dto/fleet-calendar-query.dto';
import { FleetCalendarResponseDto } from '../dto/fleet-calendar-response.dto';
import { FleetCalendarService } from '../services/fleet-calendar.service';
import {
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
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { SWAGGER_SESSION_SECURITY_SCHEME } from '../../../openapi/swagger-document';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { FleetQueryDto } from '../../vehicles/dto/fleet-query.dto';
import { FleetVehicleResponseDto } from '../../vehicles/dto/fleet-vehicle-response.dto';
import { VehicleEventResponseDto } from '../../vehicles/dto/vehicle-event-response.dto';
import { CreateFleetVehicleDto } from '../dto/create-fleet-vehicle.dto';
import { UpdateFleetVehicleDto } from '../dto/update-fleet-vehicle.dto';
import { FleetService } from '../services/fleet.service';

@ApiTags('fleet')
@ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('fleet')
export class FleetController {
  constructor(
    private readonly fleetService: FleetService,
    private readonly calendarService: FleetCalendarService,
  ) {}

  @Get()
  @ApiPaginatedResponse(FleetVehicleResponseDto)
  list(@Query() query: FleetQueryDto): Promise<PaginatedResponseDto<FleetVehicleResponseDto>> {
    return this.fleetService.listPage(query);
  }

  @Get('calendar')
  @ApiOkResponse({ type: FleetCalendarResponseDto })
  calendar(@Query() query: FleetCalendarQueryDto): Promise<FleetCalendarResponseDto> {
    return this.calendarService.getCalendar(query);
  }

  @Get('map')
  @ApiOkResponse({ type: [FleetVehicleResponseDto] })
  map(@Query() query: FleetQueryDto): Promise<FleetVehicleResponseDto[]> {
    return this.fleetService.map(query);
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
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponseDto<VehicleEventResponseDto>> {
    return this.fleetService.historyPage(id, query.page, query.limit, query.includeTotal);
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
