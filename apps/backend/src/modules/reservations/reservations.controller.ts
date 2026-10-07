import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { VehicleResponseDto } from '../vehicles/dto/vehicle-response.dto';
import { AvailabilityQueryDto } from './dto/availability-query.dto';
import { CancelReservationDto } from './dto/cancel-reservation.dto';
import { CreateReservationDto } from './dto/create-reservation.dto';
import { CustomerReservationsQueryDto } from './dto/customer-reservations-query.dto';
import { ReservationResponseDto } from './dto/reservation-response.dto';
import { ReservationsService } from './reservations.service';

@ApiTags('reservations')
@Controller('reservations')
export class ReservationsController {
  constructor(private readonly reservationsService: ReservationsService) {}

  @Get('availability')
  @ApiOkResponse({ type: VehicleResponseDto, isArray: true })
  findAvailable(@Query() query: AvailabilityQueryDto): Promise<VehicleResponseDto[]> {
    return this.reservationsService.findAvailableVehicles(query);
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

  @Patch(':id/cancel')
  @ApiOkResponse({ type: ReservationResponseDto })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelReservationDto,
  ): Promise<ReservationResponseDto> {
    return this.reservationsService.cancel(id, dto.customerEmail);
  }
}
