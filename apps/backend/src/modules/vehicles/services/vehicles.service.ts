import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { CreateFleetVehicleInput } from '../dto/create-fleet-vehicle.input';
import { SearchVehiclesQueryDto } from '../dto/search-vehicles-query.dto';
import { VehicleResponseDto } from '../dto/vehicle-response.dto';
import { Vehicle, VehicleStatus } from '../entities/vehicle.entity';
import { VehiclesRepository, type FleetStats } from '../repositories/vehicles.repository';

export interface FleetVehicleUpdate {
  readonly odometerKm?: number;
  readonly status?: VehicleStatus;
  readonly latitude?: number;
  readonly longitude?: number;
}

@Injectable()
export class VehiclesService {
  constructor(private readonly vehiclesRepository: VehiclesRepository) {}

  async search(query: SearchVehiclesQueryDto): Promise<VehicleResponseDto[]> {
    const vehicles = await this.vehiclesRepository.search(query);
    return vehicles.map(VehicleResponseDto.fromEntity);
  }

  async findEntityByIdForUpdate(manager: EntityManager, id: string): Promise<Vehicle> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(manager, id);
    if (vehicle === null) {
      throw new NotFoundException('Vehicle not found');
    }
    return vehicle;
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
