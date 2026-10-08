import { z } from 'zod';

export const vehicleCategorySchema = z.enum(['ECONOMY', 'COMPACT', 'SUV', 'VAN', 'PREMIUM']);
export const transmissionSchema = z.enum(['MANUAL', 'AUTOMATIC']);
export const fuelTypeSchema = z.enum(['PETROL', 'DIESEL', 'HYBRID', 'ELECTRIC']);
export const vehicleStatusSchema = z.enum(['AVAILABLE', 'RENTED', 'MAINTENANCE', 'INACTIVE']);
export const reservationStatusSchema = z.enum(['CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']);

export const vehicleSchema = z.object({
  id: z.uuid(),
  make: z.string(),
  model: z.string(),
  category: vehicleCategorySchema,
  transmission: transmissionSchema,
  fuelType: fuelTypeSchema,
  seats: z.number().int().positive(),
  dailyRate: z.number().nonnegative(),
  currency: z.string(),
  branchName: z.string(),
});

export const fleetVehicleSchema = vehicleSchema.extend({
  registrationPlate: z.string(),
  status: vehicleStatusSchema,
  isActive: z.boolean(),
  odometerKm: z.number().int().nonnegative(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
});

export const branchSchema = z.object({
  name: z.string(),
  address: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  isActive: z.boolean(),
});

export const authUserSchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  email: z.email(),
  role: z.enum(['CUSTOMER', 'ADMIN']),
});

export const reservationSchema = z.object({
  id: z.uuid(),
  vehicle: vehicleSchema,
  customerName: z.string(),
  customerEmail: z.email(),
  startAt: z.iso.datetime(),
  endAt: z.iso.datetime(),
  dailyRateSnapshot: z.number().nonnegative(),
  rentalDays: z.number().int().positive(),
  currency: z.string(),
  totalPrice: z.number().nonnegative(),
  status: reservationStatusSchema,
  pickupAt: z.iso.datetime().nullable(),
  pickupOdometerKm: z.number().int().nullable(),
  returnAt: z.iso.datetime().nullable(),
  returnOdometerKm: z.number().int().nullable(),
});

export const problemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string(),
  instance: z.string(),
});

export type VehicleCategory = z.infer<typeof vehicleCategorySchema>;
export type Transmission = z.infer<typeof transmissionSchema>;
export type FuelType = z.infer<typeof fuelTypeSchema>;
export type VehicleStatus = z.infer<typeof vehicleStatusSchema>;
export type ReservationStatus = z.infer<typeof reservationStatusSchema>;
export type Vehicle = z.infer<typeof vehicleSchema>;
export type FleetVehicle = z.infer<typeof fleetVehicleSchema>;
export type Branch = z.infer<typeof branchSchema>;
export type AuthUser = z.infer<typeof authUserSchema>;
export type Reservation = z.infer<typeof reservationSchema>;
export type ProblemDetails = z.infer<typeof problemDetailsSchema>;
