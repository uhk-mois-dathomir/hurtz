import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { VehicleResponseDto } from '../../vehicles/dto/vehicle-response.dto';
import { AdminReservationsQueryDto } from '../dto/admin-reservations-query.dto';
import { AvailabilityQueryDto } from '../dto/availability-query.dto';
import { CancelReservationDto } from '../dto/cancel-reservation.dto';
import { CreateReservationDto } from '../dto/create-reservation.dto';
import { CustomerReservationsQueryDto } from '../dto/customer-reservations-query.dto';
import { PickupReservationDto } from '../dto/pickup-reservation.dto';
import { ReservationResponseDto } from '../dto/reservation-response.dto';
import { ReturnReservationDto } from '../dto/return-reservation.dto';
import { ReservationsService } from '../services/reservations.service';

@ApiTags('reservations')
@Controller('reservations')
export class ReservationsController {
  constructor(private readonly reservationsService: ReservationsService) {}

  @Get('availability')
  @ApiOkResponse({ type: VehicleResponseDto, isArray: true })
  findAvailable(@Query() query: AvailabilityQueryDto): Promise<VehicleResponseDto[]> {
    return this.reservationsService.findAvailableVehicles(query);
  }

  @Get('admin')
  @ApiOkResponse({ type: ReservationResponseDto, isArray: true })
  findForAdmin(
    @Query() query: AdminReservationsQueryDto,
  ): Promise<ReservationResponseDto[]> {
    return this.reservationsService.findForAdmin(query);
  }

  @Get()
  @ApiOkResponse({ type: ReservationResponseDto, isArray: true })
  findByCustomer(
    @Query() query: CustomerReservationsQueryDto,
  ): Promise<ReservationResponseDto[]> {
    return this.reservationsService.findByCustomerEmail(query.email);
  }

  @Post()
  @ApiCreatedResponse({ type: ReservationResponseDto })
  create(@Body() dto: CreateReservationDto): Promise<ReservationResponseDto> {
    return this.reservationsService.create(dto);
  }

  @Patch('admin/:id/pickup')
  @ApiOkResponse({ type: ReservationResponseDto })
  pickupForAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PickupReservationDto,
  ): Promise<ReservationResponseDto> {
    return this.reservationsService.pickupForAdmin(id, dto);
  }

  @Patch('admin/:id/return')
  @ApiOkResponse({ type: ReservationResponseDto })
  returnForAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReturnReservationDto,
  ): Promise<ReservationResponseDto> {
    return this.reservationsService.returnForAdmin(id, dto);
  }

  @Patch('admin/:id/complete')
  @ApiOkResponse({ type: ReservationResponseDto })
  completeForAdmin(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ReservationResponseDto> {
    return this.reservationsService.completeForAdmin(id);
  }

  @Patch(':id/cancel')
  @ApiOkResponse({ type: ReservationResponseDto })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelReservationDto,
  ): Promise<ReservationResponseDto> {
    return this.reservationsService.cancel(id, dto.customerEmail);
  }
}
