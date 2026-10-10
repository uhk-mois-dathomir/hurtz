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
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { UserRole } from '../../auth/entities/user.entity';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { CreateReservationChargeDto } from '../dto/create-reservation-charge.dto';
import { ReservationChargeResponseDto } from '../dto/reservation-charge-response.dto';
import { ReservationBillingService } from '../services/reservation-billing.service';
@ApiTags('reservation billing')
@ApiCookieAuth('hurtz-session')
@UseGuards(AuthGuard, RolesGuard)
@Controller('reservations')
export class ReservationChargesController {
  constructor(private readonly billing: ReservationBillingService) {}
  @Get(':id/charges')
  @ApiOkResponse({ type: ReservationChargeResponseDto, isArray: true })
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ReservationChargeResponseDto[]> {
    return this.billing.list(id, user);
  }
  @Post('admin/:id/charges')
  @Roles(UserRole.ADMIN)
  @ApiCreatedResponse({ type: ReservationChargeResponseDto })
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CreateReservationChargeDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ReservationChargeResponseDto> {
    return this.billing.create(id, input, user.id);
  }
  @Patch('admin/:id/charges/:chargeId/void')
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: ReservationChargeResponseDto })
  void(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('chargeId', ParseUUIDPipe) chargeId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ReservationChargeResponseDto> {
    return this.billing.void(id, chargeId, user.id);
  }
}
