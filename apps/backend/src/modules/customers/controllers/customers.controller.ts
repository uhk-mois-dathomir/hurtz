import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { SWAGGER_SESSION_SECURITY_SCHEME } from '../../../openapi/swagger-document';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { CustomerProfileResponseDto } from '../dto/customer-profile-response.dto';
import { DriverReadinessQueryDto, DriverReadinessResponseDto } from '../dto/driver-readiness.dto';
import { UpdateCustomerProfileDto } from '../dto/update-customer-profile.dto';
import { CustomersService } from '../services/customers.service';

@ApiTags('customers')
@ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
@UseGuards(AuthGuard, RolesGuard)
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get('me')
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiOkResponse({ type: CustomerProfileResponseDto })
  getMine(@CurrentUser() user: AuthenticatedUser): Promise<CustomerProfileResponseDto> {
    return this.customers.getProfile(user.id);
  }

  @Patch('me')
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiOkResponse({ type: CustomerProfileResponseDto })
  updateMine(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: UpdateCustomerProfileDto,
  ): Promise<CustomerProfileResponseDto> {
    return this.customers.updateProfile(user.id, input);
  }

  @Get('me/driver-readiness')
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiOkResponse({ type: DriverReadinessResponseDto })
  async getMyDriverReadiness(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: DriverReadinessQueryDto,
  ): Promise<DriverReadinessResponseDto> {
    return DriverReadinessResponseDto.fromReadiness(
      await this.customers.getDriverReadiness(user.id, query.startAt, query.endAt ?? query.startAt),
    );
  }

  @Get(':userId/driver-readiness')
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: DriverReadinessResponseDto })
  async getDriverReadiness(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: DriverReadinessQueryDto,
  ): Promise<DriverReadinessResponseDto> {
    return DriverReadinessResponseDto.fromReadiness(
      await this.customers.getDriverReadiness(userId, query.startAt, query.endAt ?? query.startAt),
    );
  }

  @Get(':userId')
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: CustomerProfileResponseDto })
  getProfile(@Param('userId', ParseUUIDPipe) userId: string): Promise<CustomerProfileResponseDto> {
    return this.customers.getProfile(userId);
  }

  @Patch(':userId')
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: CustomerProfileResponseDto })
  updateProfile(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() input: UpdateCustomerProfileDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<CustomerProfileResponseDto> {
    return this.customers.updateProfile(userId, input, AuditSource.REST, actor.id);
  }
}
