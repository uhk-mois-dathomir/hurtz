import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { SearchVehiclesQueryDto } from '../dto/search-vehicles-query.dto';
import { VehicleResponseDto } from '../dto/vehicle-response.dto';
import { VehiclesService } from '../services/vehicles.service';

@ApiTags('vehicles')
@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly vehiclesService: VehiclesService) {}

  @Get()
  @ApiOkResponse({ type: VehicleResponseDto, isArray: true })
  search(@Query() query: SearchVehiclesQueryDto): Promise<VehicleResponseDto[]> {
    return this.vehiclesService.search(query);
  }

  @Get('branches')
  @ApiOkResponse({ type: String, isArray: true })
  findBranches(): Promise<string[]> {
    return this.vehiclesService.findBranchNames();
  }

  @Get(':id')
  @ApiOkResponse({ type: VehicleResponseDto })
  getById(@Param('id', ParseUUIDPipe) id: string): Promise<VehicleResponseDto> {
    return this.vehiclesService.getById(id);
  }
}
