import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { PublicPublicVehicleResponseDto } from '../dto/public-vehicle-response.dto';
import { SearchVehiclesQueryDto } from '../dto/search-vehicles-query.dto';
import { VehiclesService } from '../services/vehicles.service';

@ApiTags('vehicles')
@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly vehiclesService: VehiclesService) {}

  @Get()
  @ApiOkResponse({ type: PublicVehicleResponseDto, isArray: true })
  search(@Query() query: SearchVehiclesQueryDto): Promise<PublicVehicleResponseDto[]> {
    return this.vehiclesService.search(query);
  }

  @Get('branches')
  @ApiOkResponse({ type: String, isArray: true })
  findBranches(): Promise<string[]> {
    return this.vehiclesService.findBranchNames();
  }

  @Get(':id')
  @ApiOkResponse({ type: PublicVehicleResponseDto })
  getById(@Param('id', ParseUUIDPipe) id: string): Promise<PublicVehicleResponseDto> {
    return this.vehiclesService.getById(id);
  }
}
