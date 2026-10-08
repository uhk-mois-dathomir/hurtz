import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, QueryFailedError } from 'typeorm';

import { getLocalDayBounds } from '../../../common/time/time-zone';
import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import { VehicleStatus } from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { AdminReservationsQueryDto } from '../dto/admin-reservations-query.dto';
import { AvailabilityQueryDto } from '../dto/availability-query.dto';
import { PickupReservationDto } from '../dto/pickup-reservation.dto';
import { ReservationResponseDto } from '../dto/reservation-response.dto';
import { ReturnReservationDto } from '../dto/return-reservation.dto';
import { ReservationStatus } from '../entities/reservation.entity';
import {
  ReservationsRepository,
  type ReservationAdminStats,
} from '../repositories/reservations.repository';

export interface CreateReservationInput {
  readonly vehicleId: string;
  readonly customerUserId: string;
  readonly customerName: string;
  readonly customerEmail: string;
  readonly startAt: Date;
  readonly endAt: Date;
}

const MILLISECONDS_PER_DAY = 86_400_000;
const RESERVATION_OVERLAP_SQLSTATE = '23P01';

function hasDatabaseErrorCode(error: unknown): error is { code: string } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
  );
}

@Injectable()
export class ReservationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly reservationsRepository: ReservationsRepository,
    private readonly vehiclesService: VehiclesService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  async findAvailableVehicles(
    query: AvailabilityQueryDto,
  ): Promise<PublicVehicleResponseDto[]> {
    this.assertValidInterval(query.startAt, query.endAt);

    const vehicles = await this.vehiclesService.search({
      page: query.page,
      limit: query.limit,
      query: query.query,
      category: query.category,
      transmission: query.transmission,
      fuelType: query.fuelType,
      seats: query.seats,
      maxDailyRate: query.maxDailyRate,
      branch: query.branch,
    });

    const blockedVehicleIds =
      await this.reservationsRepository.findOverlappingVehicleIds(
        vehicles.map((vehicle) => vehicle.id),
        query.startAt,
        query.endAt,
      );

    return vehicles.filter((vehicle) => !blockedVehicleIds.has(vehicle.id));
  }

  async create(dto: CreateReservationInput): Promise<ReservationResponseDto> {
    this.assertValidInterval(dto.startAt, dto.endAt);
    if (dto.startAt.getTime() < Date.now() - 60_000) {
      throw new BadRequestException('Reservation start cannot be in the past');
    }

    try {
      const reservationId = await this.dataSource.transaction(async (manager) => {
        const vehicle = await this.vehiclesService.getReservationVehicleForUpdate(
          manager,
          dto.vehicleId,
        );
        if (
          !vehicle.isActive ||
          vehicle.status === VehicleStatus.INACTIVE ||
          vehicle.status === VehicleStatus.MAINTENANCE
        ) {
          throw new ConflictException(
            'Vehicle is not available for the selected rental period',
          );
        }

        const hasOverlap = await this.reservationsRepository.hasOverlap(
          manager,
          vehicle.id,
          dto.startAt,
          dto.endAt,
        );
        if (hasOverlap) {
          throw new ConflictException(
            'Vehicle is already reserved for the selected interval',
          );
        }

        const rentalDays = Math.max(
          1,
          Math.ceil(
            (dto.endAt.getTime() - dto.startAt.getTime()) /
              MILLISECONDS_PER_DAY,
          ),
        );
        const dailyRateCents = Math.round(vehicle.dailyRate * 100);
        const totalPrice = (dailyRateCents * rentalDays) / 100;

        const reservation = await this.reservationsRepository.create(manager, {
          vehicleId: vehicle.id,
          customerUserId: dto.customerUserId,
          customerName: dto.customerName.trim(),
          customerEmail: dto.customerEmail.trim().toLowerCase(),
          startAt: dto.startAt,
          endAt: dto.endAt,
          dailyRateSnapshot: vehicle.dailyRate,
          rentalDays,
          currency: vehicle.currency,
          totalPrice,
        });

        return reservation.id;
      });

      return this.getRequiredById(reservationId);
    } catch (error: unknown) {
      if (
        error instanceof QueryFailedError &&
        hasDatabaseErrorCode(error.driverError) &&
        error.driverError.code === RESERVATION_OVERLAP_SQLSTATE
      ) {
        throw new ConflictException(
          'Vehicle is already reserved for the selected interval',
        );
      }
      throw error;
    }
  }

  async findByCustomerUserId(
    customerUserId: string,
  ): Promise<ReservationResponseDto[]> {
    const reservations =
      await this.reservationsRepository.findByCustomerUserId(customerUserId);
    return reservations.map(ReservationResponseDto.fromEntity);
  }

  hasFutureConfirmedReservation(
    vehicleId: string,
  ): Promise<boolean> {
    return this.reservationsRepository.hasFutureConfirmedReservation(
      vehicleId,
      new Date(),
    );
  }

  async findForAdmin(
    query: AdminReservationsQueryDto,
  ): Promise<ReservationResponseDto[]> {
    const startFrom =
      query.startFrom === undefined ? undefined : new Date(query.startFrom);
    const startTo =
      query.startTo === undefined ? undefined : new Date(query.startTo);

    if (
      startFrom !== undefined &&
      startTo !== undefined &&
      startTo.getTime() < startFrom.getTime()
    ) {
      throw new BadRequestException('startTo must not be before startFrom');
    }

    const reservations = await this.reservationsRepository.findForAdmin({
      page: query.page,
      limit: query.limit,
      status: query.status,
      query: query.query,
      startFrom,
      startTo,
    });
    return reservations.map(ReservationResponseDto.fromEntity);
  }

  getAdminStats(): Promise<ReservationAdminStats> {
    const timeZone =
      this.config?.get<string>('BUSINESS_TIME_ZONE') ?? 'Europe/Prague';
    const { start, end } = getLocalDayBounds(new Date(), timeZone);
    return this.reservationsRepository.getAdminStats(start, end);
  }

  async pickupForAdmin(
    id: string,
    dto: PickupReservationDto,
  ): Promise<ReservationResponseDto> {
    await this.dataSource.transaction(async (manager) => {
      const reservation = await this.reservationsRepository.findByIdForUpdate(
        manager,
        id,
      );
      if (reservation === null) {
        throw new NotFoundException('Reservation not found');
      }
      if (reservation.status !== ReservationStatus.CONFIRMED) {
        throw new ConflictException('Only confirmed reservations can be picked up');
      }
      if (reservation.pickupAt !== null) {
        throw new ConflictException('Reservation has already been picked up');
      }

      const now = new Date();
      if (now.getTime() < reservation.startAt.getTime()) {
        throw new ConflictException(
          'Reservation cannot be picked up before its start time',
        );
      }
      if (now.getTime() >= reservation.endAt.getTime()) {
        throw new ConflictException(
          'Reservation cannot be picked up after its end time',
        );
      }

      await this.vehiclesService.checkOutForRental(
        manager,
        reservation.vehicleId,
        dto.odometerKm,
      );

      reservation.pickupAt = now;
      reservation.pickupOdometerKm = dto.odometerKm;
      await this.reservationsRepository.saveWithManager(manager, reservation);
    });

    return this.getRequiredById(id);
  }

  async returnForAdmin(
    id: string,
    dto: ReturnReservationDto,
  ): Promise<ReservationResponseDto> {
    await this.dataSource.transaction(async (manager) => {
      const reservation = await this.reservationsRepository.findByIdForUpdate(
        manager,
        id,
      );
      if (reservation === null) {
        throw new NotFoundException('Reservation not found');
      }
      if (reservation.status !== ReservationStatus.CONFIRMED) {
        throw new ConflictException('Only active reservations can be returned');
      }
      if (reservation.pickupAt === null || reservation.pickupOdometerKm === null) {
        throw new ConflictException('Reservation has not been picked up');
      }
      if (reservation.returnAt !== null) {
        throw new ConflictException('Reservation has already been returned');
      }
      if (dto.odometerKm < reservation.pickupOdometerKm) {
        throw new BadRequestException(
          'Return odometer cannot be lower than pick-up odometer',
        );
      }

      await this.vehiclesService.checkInFromRental(
        manager,
        reservation.vehicleId,
        dto.odometerKm,
      );

      reservation.returnAt = new Date();
      reservation.returnOdometerKm = dto.odometerKm;
      reservation.status = ReservationStatus.COMPLETED;
      await this.reservationsRepository.saveWithManager(manager, reservation);
    });

    return this.getRequiredById(id);
  }

  async cancel(
    id: string,
    customerUserId: string,
  ): Promise<ReservationResponseDto> {
    const reservation = await this.reservationsRepository.findById(id);

    if (
      reservation === null ||
      reservation.customerUserId !== customerUserId
    ) {
      throw new NotFoundException('Reservation not found');
    }
    if (reservation.status === ReservationStatus.CANCELLED) {
      return ReservationResponseDto.fromEntity(reservation);
    }
    if (
      reservation.status === ReservationStatus.COMPLETED ||
      reservation.status === ReservationStatus.NO_SHOW
    ) {
      throw new ConflictException('Closed reservation cannot be cancelled');
    }
    if (reservation.pickupAt !== null) {
      throw new ConflictException('Picked-up reservation cannot be cancelled');
    }
    if (reservation.startAt.getTime() <= Date.now()) {
      throw new ConflictException(
        'Reservation can no longer be cancelled after pick-up time',
      );
    }

    reservation.status = ReservationStatus.CANCELLED;
    return ReservationResponseDto.fromEntity(
      await this.reservationsRepository.save(reservation),
    );
  }

  async markNoShowForAdmin(id: string): Promise<ReservationResponseDto> {
    const reservation = await this.reservationsRepository.findById(id);
    if (reservation === null) {
      throw new NotFoundException('Reservation not found');
    }
    if (reservation.status === ReservationStatus.NO_SHOW) {
      return ReservationResponseDto.fromEntity(reservation);
    }
    if (reservation.status !== ReservationStatus.CONFIRMED) {
      throw new ConflictException(
        'Only confirmed reservations can be marked as no-show',
      );
    }
    if (reservation.pickupAt !== null) {
      throw new ConflictException(
        'Picked-up reservation cannot be marked as no-show',
      );
    }
    if (reservation.startAt.getTime() > Date.now()) {
      throw new ConflictException(
        'Reservation cannot be marked as no-show before pick-up time',
      );
    }

    reservation.status = ReservationStatus.NO_SHOW;
    return ReservationResponseDto.fromEntity(
      await this.reservationsRepository.save(reservation),
    );
  }

  private async getRequiredById(id: string): Promise<ReservationResponseDto> {
    const reservation = await this.reservationsRepository.findById(id);
    if (reservation === null) {
      throw new NotFoundException('Reservation not found');
    }
    return ReservationResponseDto.fromEntity(reservation);
  }

  private assertValidInterval(startAt: Date, endAt: Date): void {
    if (endAt.getTime() <= startAt.getTime()) {
      throw new BadRequestException(
        'Reservation end must be after reservation start',
      );
    }
  }
}
