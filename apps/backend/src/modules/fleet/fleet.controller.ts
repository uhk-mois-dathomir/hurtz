import { Body, Controller, Get, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { VehicleResponseDto } from '../vehicles/dto/vehicle-response.dto';
import { UpdateFleetVehicleDto } from './dto/update-fleet-vehicle.dto';
import { FleetService } from './fleet.service';

@ApiTags('fleet')
@Controller('fleet')
export class FleetController {
  constructor(private readonly fleetService: FleetService) {}

  @Get()
  @ApiOkResponse({ type: VehicleResponseDto, isArray: true })
  list(): Promise<VehicleResponseDto[]> {
    return this.fleetService.list();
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
