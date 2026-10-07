import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { VehicleResponseDto } from '../../vehicles/dto/vehicle-response.dto';
import { CreateFleetVehicleDto } from '../dto/create-fleet-vehicle.dto';
import { UpdateFleetVehicleDto } from '../dto/update-fleet-vehicle.dto';
import { FleetService } from '../services/fleet.service';

@ApiTags('fleet')
@Controller('fleet')
export class FleetController {
  constructor(private readonly fleetService: FleetService) {}

  @Get()
  @ApiOkResponse({ type: VehicleResponseDto, isArray: true })
  list(): Promise<VehicleResponseDto[]> {
    return this.fleetService.list();
  }

  @Post()
  @ApiCreatedResponse({ type: VehicleResponseDto })
  create(@Body() dto: CreateFleetVehicleDto): Promise<VehicleResponseDto> {
    return this.fleetService.create(dto);
  }

  @Patch(':id')
  @ApiOkResponse({ type: VehicleResponseDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFleetVehicleDto,
  ): Promise<VehicleResponseDto> {
    return this.fleetService.update(id, dto);
  }
}
