import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { CreateFleetVehicleInput } from '../dto/create-fleet-vehicle.input';
import { SearchVehiclesQueryDto } from '../dto/search-vehicles-query.dto';
import { VehicleResponseDto } from '../dto/vehicle-response.dto';
import { VehicleStatus } from '../entities/vehicle.entity';
import { VehiclesRepository, type FleetStats } from '../repositories/vehicles.repository';

export interface FleetVehicleUpdate {
  readonly odometerKm?: number;
  readonly status?: VehicleStatus;
  readonly latitude?: number;
  readonly longitude?: number;
}

export interface ReservationVehicleSnapshot {
  readonly id: string;
  readonly dailyRate: number;
  readonly status: VehicleStatus;
  readonly isActive: boolean;
}

@Injectable()
export class VehiclesService {
  constructor(private readonly vehiclesRepository: VehiclesRepository) {}

  async search(query: SearchVehiclesQueryDto): Promise<VehicleResponseDto[]> {
    const vehicles = await this.vehiclesRepository.search(query);
    return vehicles.map(VehicleResponseDto.fromEntity);
  }

  async getReservationVehicleForUpdate(
    manager: EntityManager,
    id: string,
  ): Promise<ReservationVehicleSnapshot> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(manager, id);
    if (vehicle === null) {
      throw new NotFoundException('Vehicle not found');
    }
    return {
      id: vehicle.id,
      dailyRate: vehicle.dailyRate,
      status: vehicle.status,
      isActive: vehicle.isActive,
    };
  }

  async checkOutForRental(
    manager: EntityManager,
    id: string,
    odometerKm: number,
  ): Promise<void> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(manager, id);
    if (vehicle === null) {
      throw new NotFoundException('Vehicle not found');
    }
    if (!vehicle.isActive || vehicle.status !== VehicleStatus.AVAILABLE) {
      throw new ConflictException('Vehicle is not available for pick-up');
    }
    if (odometerKm < vehicle.odometerKm) {
      throw new BadRequestException('Pick-up odometer cannot decrease');
    }

    vehicle.odometerKm = odometerKm;
    vehicle.status = VehicleStatus.RENTED;
    vehicle.updatedAt = new Date();
    await this.vehiclesRepository.saveWithManager(manager, vehicle);
  }

  async checkInFromRental(
    manager: EntityManager,
    id: string,
    odometerKm: number,
  ): Promise<void> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(manager, id);
    if (vehicle === null) {
      throw new NotFoundException('Vehicle not found');
    }
    if (vehicle.status !== VehicleStatus.RENTED) {
      throw new ConflictException('Vehicle is not currently rented');
    }
    if (odometerKm < vehicle.odometerKm) {
      throw new BadRequestException('Return odometer cannot decrease');
    }

    vehicle.odometerKm = odometerKm;
    vehicle.status = VehicleStatus.AVAILABLE;
    vehicle.isActive = true;
    vehicle.updatedAt = new Date();
    await this.vehiclesRepository.saveWithManager(manager, vehicle);
  }

  async getById(id: string): Promise<VehicleResponseDto> {
    const vehicle = await this.vehiclesRepository.findById(id);
    if (vehicle === null) {
      throw new NotFoundException('Vehicle not found');
    }
    return VehicleResponseDto.fromEntity(vehicle);
  }

  async listFleet(): Promise<VehicleResponseDto[]> {
    const vehicles = await this.vehiclesRepository.findFleet();
    return vehicles.map(VehicleResponseDto.fromEntity);
  }

  getFleetStats(): Promise<FleetStats> {
    return this.vehiclesRepository.getFleetStats();
  }

  findBranchNames(): Promise<string[]> {
    return this.vehiclesRepository.findBranchNames();
  }

  async createFleetVehicle(input: CreateFleetVehicleInput): Promise<VehicleResponseDto> {
    const now = new Date();
    const vehicle = this.vehiclesRepository.create({
      ...input,
      make: input.make.trim(),
      model: input.model.trim(),
      branchName: input.branchName.trim(),
    });
    vehicle.createdAt = now;
    vehicle.updatedAt = now;

    return VehicleResponseDto.fromEntity(await this.vehiclesRepository.save(vehicle));
  }

  async updateFleetVehicle(id: string, update: FleetVehicleUpdate): Promise<VehicleResponseDto> {
    const vehicle = await this.vehiclesRepository.findById(id);
    if (vehicle === null) {
      throw new NotFoundException('Vehicle not found');
    }

    if (
      update.status !== undefined &&
      update.status !== vehicle.status &&
      (update.status === VehicleStatus.RENTED ||
        vehicle.status === VehicleStatus.RENTED)
    ) {
      throw new ConflictException(
        'RENTED status is managed by reservation pick-up and return',
      );
    }

    if (update.odometerKm !== undefined) {
      if (update.odometerKm < vehicle.odometerKm) {
        throw new BadRequestException('Odometer cannot decrease');
      }
      vehicle.odometerKm = update.odometerKm;
    }
    if (update.status !== undefined) {
      vehicle.status = update.status;
      vehicle.isActive = update.status !== VehicleStatus.INACTIVE;
    }
    if (update.latitude !== undefined) {
      vehicle.latitude = update.latitude;
    }
    if (update.longitude !== undefined) {
      vehicle.longitude = update.longitude;
    }
    vehicle.updatedAt = new Date();

    return VehicleResponseDto.fromEntity(await this.vehiclesRepository.save(vehicle));
  }
}
