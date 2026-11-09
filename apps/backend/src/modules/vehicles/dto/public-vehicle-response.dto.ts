import type { FuelType, Transmission, Vehicle, VehicleCategory } from '../entities/vehicle.entity';

export class PublicVehicleResponseDto {
  id!: string;

  make!: string;

  model!: string;

  category!: VehicleCategory;

  transmission!: Transmission;

  fuelType!: FuelType;

  seats!: number;

  dailyRate!: number;

  currency!: string;

  branchName!: string;

  static fromEntity(
    this: void,
    vehicle: Pick<
      Vehicle,
      | 'id'
      | 'make'
      | 'model'
      | 'category'
      | 'transmission'
      | 'fuelType'
      | 'seats'
      | 'dailyRate'
      | 'currency'
      | 'branchName'
    >,
  ): PublicVehicleResponseDto {
    return {
      id: vehicle.id,
      make: vehicle.make,
      model: vehicle.model,
      category: vehicle.category,
      transmission: vehicle.transmission,
      fuelType: vehicle.fuelType,
      seats: vehicle.seats,
      dailyRate: vehicle.dailyRate,
      currency: vehicle.currency,
      branchName: vehicle.branchName,
    };
  }
}
