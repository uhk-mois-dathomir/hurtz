import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { SWAGGER_SESSION_SECURITY_SCHEME } from '../../../openapi/swagger-document';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { ApiPaginatedResponse } from '../../../common/dto/api-paginated-response.decorator';
import type { PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import {
  AdminCustomerDetailDto,
  AdminCustomerListItemDto,
  AdminCustomersQueryDto,
} from '../dto/admin-customers.dto';
import { AdminDashboardResponseDto } from '../dto/admin-dashboard-response.dto';
import { AdminService } from '../services/admin.service';

@ApiTags('admin')
@ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('dashboard')
  @ApiOkResponse({ type: AdminDashboardResponseDto })
  getDashboard(): Promise<AdminDashboardResponseDto> {
    return this.adminService.getDashboard();
  }

  @Get('customers')
  @ApiPaginatedResponse(AdminCustomerListItemDto)
  listCustomers(
    @Query() query: AdminCustomersQueryDto,
  ): Promise<PaginatedResponseDto<AdminCustomerListItemDto>> {
    return this.adminService.listCustomers(query);
  }

  @Get('customers/:userId')
  @ApiOkResponse({ type: AdminCustomerDetailDto })
  getCustomer(@Param('userId', ParseUUIDPipe) userId: string): Promise<AdminCustomerDetailDto> {
    return this.adminService.getCustomer(userId);
  }
}
