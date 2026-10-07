import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { VehicleResponseDto } from '../vehicles/dto/vehicle-response.dto';
import { VehicleStatus } from '../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../vehicles/vehicles.service';
import { AvailabilityQueryDto } from './dto/availability-query.dto';
import { CreateReservationDto } from './dto/create-reservation.dto';
import { ReservationResponseDto } from './dto/reservation-response.dto';
import { ReservationsRepository } from './reservations.repository';

const MILLISECONDS_PER_DAY = 86_400_000;

@Injectable()
export class ReservationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly reservationsRepository: ReservationsRepository,
    private readonly vehiclesService: VehiclesService,
  ) {}

  async findAvailableVehicles(query: AvailabilityQueryDto): Promise<VehicleResponseDto[]> {
    this.assertValidInterval(query.startAt, query.endAt);

    const vehicles = await this.vehiclesService.search({
      category: query.category,
      transmission: query.transmission,
      seats: query.seats,
      maxDailyRate: query.maxDailyRate,
      branch: query.branch,
    });

    const blockedVehicleIds = await this.reservationsRepository.findOverlappingVehicleIds(
      vehicles.map((vehicle) => vehicle.id),
      query.startAt,
      query.endAt,
    );

    return vehicles.filter(
      (vehicle) =>
        vehicle.status === VehicleStatus.AVAILABLE && !blockedVehicleIds.has(vehicle.id),
    );
  }

  async create(dto: CreateReservationDto): Promise<ReservationResponseDto> {
    this.assertValidInterval(dto.startAt, dto.endAt);
    if (dto.startAt.getTime() < Date.now() - 60_000) {
      throw new BadRequestException('Reservation start cannot be in the past');
    }

    return this.dataSource.transaction(async (manager) => {
      // The row lock serializes competing reservations for one vehicle so two users cannot book it simultaneously.
      const vehicle = await this.vehiclesService.findEntityByIdForUpdate(manager, dto.vehicleId);
      if (!vehicle.isActive || vehicle.status !== VehicleStatus.AVAILABLE) {
        throw new ConflictException('Vehicle is not currently available for reservation');
      }

      const hasOverlap = await this.reservationsRepository.hasOverlap(
        manager,
        vehicle.id,
        dto.startAt,
        dto.endAt,
      );
      if (hasOverlap) {
        throw new ConflictException('Vehicle is already reserved for the selected interval');
      }

      const rentalDays = Math.max(
        1,
        Math.ceil((dto.endAt.getTime() - dto.startAt.getTime()) / MILLISECONDS_PER_DAY),
      );
      const totalPrice = Math.round(vehicle.dailyRate * rentalDays * 100) / 100;

      const reservation = await this.reservationsRepository.create(manager, {
        vehicleId: vehicle.id,
        customerName: dto.customerName.trim(),
        customerEmail: dto.customerEmail.trim().toLowerCase(),
        startAt: dto.startAt,
        endAt: dto.endAt,
        totalPrice,
      });
      reservation.vehicle = vehicle;

      return ReservationResponseDto.fromEntity(reservation);
    });
  }

  async findByCustomerEmail(email: string): Promise<ReservationResponseDto[]> {
    if (email.trim() === '') {
      throw new BadRequestException('Customer e-mail is required');
    }
    const reservations = await this.reservationsRepository.findByCustomerEmail(email);
    return reservations.map(ReservationResponseDto.fromEntity);
  }

  private assertValidInterval(startAt: Date, endAt: Date): void {
    if (endAt.getTime() <= startAt.getTime()) {
      throw new BadRequestException('Reservation end must be after reservation start');
    }
  }
}
