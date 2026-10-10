import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { UserRole } from '../../auth/entities/user.entity';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { CustomerProfileResponseDto } from '../dto/customer-profile-response.dto';
import { UpdateCustomerProfileDto } from '../dto/update-customer-profile.dto';
import { VerifyDriverLicenseDto } from '../dto/verify-driver-license.dto';
import { CustomersService } from '../services/customers.service';

@ApiTags('customers')
@ApiCookieAuth('hurtz-session')
@UseGuards(AuthGuard, RolesGuard)
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}
  @Get('me')
  @Roles(UserRole.CUSTOMER)
  @ApiOkResponse({ type: CustomerProfileResponseDto })
  getMine(@CurrentUser() user: AuthenticatedUser): Promise<CustomerProfileResponseDto> {
    return this.customers.getProfile(user.id);
  }
  @Patch('me')
  @Roles(UserRole.CUSTOMER)
  @ApiOkResponse({ type: CustomerProfileResponseDto })
  updateMine(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: UpdateCustomerProfileDto,
  ): Promise<CustomerProfileResponseDto> {
    return this.customers.updateProfile(user.id, input);
  }
  @Get(':userId')
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: CustomerProfileResponseDto })
  getProfile(@Param('userId', ParseUUIDPipe) userId: string): Promise<CustomerProfileResponseDto> {
    return this.customers.getProfile(userId);
  }
  @Patch(':userId/driver-license-verification')
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: CustomerProfileResponseDto })
  verify(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() input: VerifyDriverLicenseDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CustomerProfileResponseDto> {
    return this.customers.verifyDriverLicense(userId, input.verified, user.id);
  }
}
