import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiTags } from '@nestjs/swagger';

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
import { CreateVehicleServiceRecordDto } from '../dto/create-vehicle-service-record.dto';
import { VehicleServiceRecordResponseDto } from '../dto/vehicle-service-record-response.dto';
import { VehicleServiceRecordsService } from '../services/vehicle-service-records.service';

@ApiTags('fleet service history')
@ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('fleet/:vehicleId/service-records')
export class VehicleServiceRecordsController {
  constructor(private readonly records: VehicleServiceRecordsService) {}

  @Get()
  @ApiPaginatedResponse(VehicleServiceRecordResponseDto)
  list(
    @Param('vehicleId', ParseUUIDPipe) id: string,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponseDto<VehicleServiceRecordResponseDto>> {
    return this.records.list(id, query.page, query.limit, query.includeTotal);
  }

  @Post()
  @ApiCreatedResponse({ type: VehicleServiceRecordResponseDto })
  create(
    @Param('vehicleId', ParseUUIDPipe) id: string,
    @Body() input: CreateVehicleServiceRecordDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<VehicleServiceRecordResponseDto> {
    return this.records.create(id, input, user.id);
  }
}
