import { CatalogueSummaryDto } from '../dto/catalogue-summary.dto';
import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { ApiPaginatedResponse } from '../../../common/dto/api-paginated-response.decorator';
import type { PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { PublicVehicleListItemResponseDto } from '../dto/public-vehicle-list-item.dto';
import { PublicVehicleResponseDto } from '../dto/public-vehicle-response.dto';
import { SearchVehiclesQueryDto } from '../dto/search-vehicles-query.dto';
import { VehiclesService } from '../services/vehicles.service';

@ApiTags('vehicles')
@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly vehiclesService: VehiclesService) {}

  @Get()
  @ApiPaginatedResponse(PublicVehicleListItemResponseDto)
  search(
    @Query() query: SearchVehiclesQueryDto,
  ): Promise<PaginatedResponseDto<PublicVehicleListItemResponseDto>> {
    return this.vehiclesService.searchPage(query);
  }

  @Get('summary')
  @ApiOkResponse({ type: CatalogueSummaryDto })
  summary(): Promise<CatalogueSummaryDto> {
    return this.vehiclesService.getCatalogueSummary();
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
