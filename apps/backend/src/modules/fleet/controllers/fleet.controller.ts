import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { FleetFleetVehicleResponseDto } from '../../vehicles/dto/fleet-vehicle-response.dto';
import { CreateFleetVehicleDto } from '../dto/create-fleet-vehicle.dto';
import { UpdateFleetVehicleDto } from '../dto/update-fleet-vehicle.dto';
import { FleetService } from '../services/fleet.service';

@ApiTags('fleet')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('fleet')
export class FleetController {
  constructor(private readonly fleetService: FleetService) {}

  @Get()
  @ApiOkResponse({ type: FleetVehicleResponseDto, isArray: true })
  list(): Promise<FleetVehicleResponseDto[]> {
    return this.fleetService.list();
  }

  @Post()
  @ApiCreatedResponse({ type: FleetVehicleResponseDto })
  create(@Body() dto: CreateFleetVehicleDto): Promise<FleetVehicleResponseDto> {
    return this.fleetService.create(dto);
  }

  @Patch(':id')
  @ApiOkResponse({ type: FleetVehicleResponseDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFleetVehicleDto,
  ): Promise<FleetVehicleResponseDto> {
    return this.fleetService.update(id, dto);
  }
}
