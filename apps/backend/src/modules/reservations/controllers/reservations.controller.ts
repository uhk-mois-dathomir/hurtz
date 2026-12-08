import { BranchResponseDto } from '../../branches/dto/branch-response.dto';
import { AfterHoursReturnsService } from '../services/after-hours-returns.service';
import { ReportAfterHoursReturnDto } from '../dto/report-after-hours-return.dto';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';

import { ApiPaginatedResponse } from '../../../common/dto/api-paginated-response.decorator';
import type { PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { SWAGGER_SESSION_SECURITY_SCHEME } from '../../../openapi/swagger-document';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { PublicVehicleListItemResponseDto } from '../../vehicles/dto/public-vehicle-list-item.dto';
import { AdminCreateReservationDto } from '../dto/admin-create-reservation.dto';
import { AdminReservationResponseDto } from '../dto/admin-reservation-response.dto';
import { AdminReservationsQueryDto } from '../dto/admin-reservations-query.dto';
import { AvailabilityQueryDto } from '../dto/availability-query.dto';
import { CancelReservationDto } from '../dto/cancel-reservation.dto';
import { ChangeReservationDto, QuoteReservationChangeDto } from '../dto/change-reservation.dto';
import { ConfirmReservationDto } from '../dto/confirm-reservation.dto';
import { CreateReservationDto } from '../dto/create-reservation.dto';
import { CreateVehicleBlockDto } from '../dto/create-vehicle-block.dto';
import { CustomerReservationListItemDto } from '../dto/customer-reservation-list-item.dto';
import { DriverVerificationResponseDto } from '../dto/driver-verification-response.dto';
import {
  HandoverReportResponseDto,
  HandoverReportsResponseDto,
  SubmitHandoverReportDto,
} from '../dto/handover-report.dto';
import { PickupReadinessResponseDto } from '../dto/pickup-readiness-response.dto';
import { PickupReservationDto } from '../dto/pickup-reservation.dto';
import { ReservationChangeQuoteResponseDto } from '../dto/reservation-change-quote-response.dto';
import { ReservationQuoteResponseDto } from '../dto/reservation-quote-response.dto';
import { ReservationResponseDto } from '../dto/reservation-response.dto';
import { ReservationsPageQueryDto } from '../dto/reservations-page-query.dto';
import { ReturnReservationDto } from '../dto/return-reservation.dto';
import { VehicleBlockResponseDto } from '../dto/vehicle-block-response.dto';
import { HandoverReportsService } from '../services/handover-reports.service';
import { RentalLifecycleService } from '../services/rental-lifecycle.service';
import { ReservationChangeService } from '../services/reservation-change.service';
import { ReservationQuoteService } from '../services/reservation-quote.service';
import { ReservationsService } from '../services/reservations.service';
import { VehicleBlocksService } from '../services/vehicle-blocks.service';

@ApiTags('reservations')
@Controller('reservations')
export class ReservationsController {
  constructor(
    private readonly reservationsService: ReservationsService,
    private readonly quoteService: ReservationQuoteService,
    private readonly changeService: ReservationChangeService,
    private readonly lifecycleService: RentalLifecycleService,
    private readonly vehicleBlocksService: VehicleBlocksService,
    private readonly afterHoursReturns: AfterHoursReturnsService,
    private readonly handoverReports: HandoverReportsService,
  ) {}

  @Get('availability')
  @ApiPaginatedResponse(PublicVehicleListItemResponseDto)
  findAvailable(
    @Query() query: AvailabilityQueryDto,
  ): Promise<PaginatedResponseDto<PublicVehicleListItemResponseDto>> {
    return this.reservationsService.findAvailableVehiclesPage(query);
  }

  @Get('admin')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiPaginatedResponse(ReservationResponseDto)
  findForAdmin(
    @Query() query: AdminReservationsQueryDto,
  ): Promise<PaginatedResponseDto<ReservationResponseDto>> {
    return this.reservationsService.findForAdminPage(query);
  }

  @Post('admin')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Unique client retry key, 1–128 printable ASCII characters. Matching retries return the original booking.',
  })
  @ApiCreatedResponse({ type: ReservationResponseDto })
  createForAdmin(
    @Body() dto: AdminCreateReservationDto,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<ReservationResponseDto> {
    return this.reservationsService.createForAdmin({ ...dto, idempotencyKey }, user.id);
  }

  @Post('admin/:id/change-quote')
  @HttpCode(200)
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: ReservationChangeQuoteResponseDto })
  async quoteChangeForAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: QuoteReservationChangeDto,
  ): Promise<ReservationChangeQuoteResponseDto> {
    return ReservationChangeQuoteResponseDto.fromChangeQuote(
      await this.changeService.quoteChangeForAdmin({
        reservationId: id,
        startAt: dto.startAt,
        endAt: dto.endAt,
      }),
    );
  }

  @Patch('admin/:id/change')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: ReservationResponseDto })
  changeForAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeReservationDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ReservationResponseDto> {
    return this.changeService.changeForAdmin(user.id, {
      reservationId: id,
      startAt: dto.startAt,
      endAt: dto.endAt,
      quoteFingerprint: dto.quoteFingerprint,
      quotedTotalPriceCents: dto.quotedTotalPriceCents,
      quotedCurrency: dto.quotedCurrency,
    });
  }

  @Patch('admin/:id/cancel')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: ReservationResponseDto })
  cancelForAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CancelReservationDto = new CancelReservationDto(),
  ): Promise<ReservationResponseDto> {
    return this.reservationsService.cancelForAdmin(id, user.id, dto.reason);
  }

  @Get('admin/:id/driver-verification')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: DriverVerificationResponseDto })
  getDriverVerification(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<DriverVerificationResponseDto> {
    return this.reservationsService.getDriverVerificationForAdmin(id);
  }

  @Get('admin/:id/pickup-readiness')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: PickupReadinessResponseDto })
  getPickupReadiness(@Param('id', ParseUUIDPipe) id: string): Promise<PickupReadinessResponseDto> {
    return this.lifecycleService.getPickupReadiness(id);
  }

  /** The customer's own hand-over reports, shown to staff beside their record. */
  @Get('admin/:id/handover-reports')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: HandoverReportsResponseDto })
  getHandoverReportsForAdmin(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<HandoverReportsResponseDto> {
    return this.handoverReports.listForAdmin(id);
  }

  @Get('admin/overdue')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiPaginatedResponse(ReservationResponseDto)
  findOverdueRentalsForAdmin(
    @Query() query: ReservationsPageQueryDto,
  ): Promise<PaginatedResponseDto<ReservationResponseDto>> {
    return this.reservationsService.findOverdueRentalsForAdminPage(
      query.page,
      query.limit,
      query.includeTotal,
    );
  }

  @Get('admin/:id')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: AdminReservationResponseDto })
  getForAdmin(@Param('id', ParseUUIDPipe) id: string): Promise<AdminReservationResponseDto> {
    return this.reservationsService.getForAdmin(id);
  }

  @Get('admin/vehicles/:vehicleId/maintenance')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: VehicleBlockResponseDto, isArray: true })
  listMaintenance(
    @Param('vehicleId', ParseUUIDPipe) vehicleId: string,
  ): Promise<VehicleBlockResponseDto[]> {
    return this.vehicleBlocksService.listVehicleBlocksForAdmin(vehicleId);
  }

  @Post('admin/vehicles/:vehicleId/maintenance')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiCreatedResponse({ type: VehicleBlockResponseDto })
  createMaintenance(
    @Param('vehicleId', ParseUUIDPipe) vehicleId: string,
    @Body() dto: CreateVehicleBlockDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<VehicleBlockResponseDto> {
    return this.vehicleBlocksService.createVehicleBlockForAdmin(vehicleId, dto, user.id);
  }

  @Delete('admin/vehicles/:vehicleId/maintenance/:blockId')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @HttpCode(204)
  deleteMaintenance(
    @Param('vehicleId', ParseUUIDPipe) vehicleId: string,
    @Param('blockId', ParseUUIDPipe) blockId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.vehicleBlocksService.deleteVehicleBlockForAdmin(vehicleId, blockId, user.id);
  }

  @Get()
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard)
  @ApiPaginatedResponse(CustomerReservationListItemDto)
  findByCustomer(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ReservationsPageQueryDto,
  ): Promise<PaginatedResponseDto<CustomerReservationListItemDto>> {
    return this.reservationsService.findByCustomerPage(user.id, query);
  }

  @Get(':id')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard)
  @ApiOkResponse({ type: ReservationResponseDto })
  getMine(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ReservationResponseDto> {
    return this.reservationsService.getByCustomerId(id, user.id);
  }

  @Post('quote')
  @HttpCode(200)
  @ApiOkResponse({ type: ReservationQuoteResponseDto })
  async quote(@Body() dto: CreateReservationDto): Promise<ReservationQuoteResponseDto> {
    return ReservationQuoteResponseDto.fromQuote(await this.quoteService.quote(dto));
  }

  @Post()
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Unique client retry key, 1–128 printable ASCII characters. Matching retries return the original booking while the key is retained (DATA_RETENTION_DAYS, default 30).',
  })
  @ApiCreatedResponse({ type: ReservationResponseDto })
  create(
    @Body() dto: ConfirmReservationDto,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<ReservationResponseDto> {
    return this.reservationsService.create({
      ...dto,
      customerUserId: user.id,
      customerName: user.fullName,
      customerEmail: user.email,
      idempotencyKey,
    });
  }

  @Get(':id/return-branch')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiOkResponse({ type: BranchResponseDto })
  getReturnBranch(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<BranchResponseDto> {
    return this.afterHoursReturns.getReturnBranch(id, user.id);
  }

  @Post(':id/after-hours-return')
  @HttpCode(200)
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiOkResponse({ type: ReservationResponseDto })
  reportAfterHoursReturn(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: ReportAfterHoursReturnDto,
  ): Promise<ReservationResponseDto> {
    return this.afterHoursReturns.report(id, user.id, input);
  }

  @Get(':id/handover-reports')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiOkResponse({ type: HandoverReportsResponseDto })
  getHandoverReports(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<HandoverReportsResponseDto> {
    return this.handoverReports.listForCustomer(id, user.id);
  }

  /** The customer records the checklist, readings and notes for a pick-up or a return. */
  @Post(':id/handover-reports')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiCreatedResponse({ type: HandoverReportResponseDto })
  submitHandoverReport(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: SubmitHandoverReportDto,
  ): Promise<HandoverReportResponseDto> {
    return this.handoverReports.submit(id, user.id, input);
  }

  @Post(':id/change-quote')
  @HttpCode(200)
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard)
  @ApiOkResponse({ type: ReservationChangeQuoteResponseDto })
  async quoteChange(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: QuoteReservationChangeDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ReservationChangeQuoteResponseDto> {
    return ReservationChangeQuoteResponseDto.fromChangeQuote(
      await this.changeService.quoteChangeForCustomer(user.id, {
        reservationId: id,
        startAt: dto.startAt,
        endAt: dto.endAt,
      }),
    );
  }

  @Patch(':id/change')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard)
  @ApiOkResponse({ type: ReservationResponseDto })
  change(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeReservationDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ReservationResponseDto> {
    return this.changeService.changeForCustomer(user.id, {
      reservationId: id,
      startAt: dto.startAt,
      endAt: dto.endAt,
      quoteFingerprint: dto.quoteFingerprint,
      quotedTotalPriceCents: dto.quotedTotalPriceCents,
      quotedCurrency: dto.quotedCurrency,
    });
  }

  @Patch('admin/:id/pickup')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: ReservationResponseDto })
  pickupForAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PickupReservationDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ReservationResponseDto> {
    return this.lifecycleService.pickupForAdmin(id, dto, user.id);
  }

  @Patch('admin/:id/return')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: ReservationResponseDto })
  returnForAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReturnReservationDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ReservationResponseDto> {
    return this.lifecycleService.returnForAdmin(id, dto, user.id);
  }

  @Patch('admin/:id/no-show')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: ReservationResponseDto })
  markNoShowForAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ReservationResponseDto> {
    return this.lifecycleService.markNoShowForAdmin(id, user.id);
  }

  @Patch(':id/cancel')
  @ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
  @UseGuards(AuthGuard)
  @ApiOkResponse({ type: ReservationResponseDto })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CancelReservationDto = new CancelReservationDto(),
  ): Promise<ReservationResponseDto> {
    return this.reservationsService.cancel(id, user.id, dto.reason);
  }
}
