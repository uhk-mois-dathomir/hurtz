import { z } from 'zod';

export const vehicleCategorySchema = z.enum(['ECONOMY', 'COMPACT', 'SUV', 'VAN', 'PREMIUM']);
export const transmissionSchema = z.enum(['MANUAL', 'AUTOMATIC']);
export const fuelTypeSchema = z.enum(['PETROL', 'DIESEL', 'HYBRID', 'ELECTRIC']);
export const vehicleStatusSchema = z.enum(['AVAILABLE', 'RENTED', 'MAINTENANCE', 'INACTIVE']);
export const reservationStatusSchema = z.enum(['CONFIRMED', 'CANCELLED', 'COMPLETED']);

export const vehicleSchema = z.object({
  id: z.uuid(),
  make: z.string(),
  model: z.string(),
  category: vehicleCategorySchema,
  transmission: transmissionSchema,
  fuelType: fuelTypeSchema,
  seats: z.number().int().positive(),
  dailyRate: z.number().nonnegative(),
  status: vehicleStatusSchema,
  odometerKm: z.number().int().nonnegative(),
  branchName: z.string(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
});

export const reservationSchema = z.object({
  id: z.uuid(),
  vehicle: vehicleSchema,
  customerName: z.string(),
  customerEmail: z.email(),
  startAt: z.iso.datetime(),
  endAt: z.iso.datetime(),
  totalPrice: z.number().nonnegative(),
  status: reservationStatusSchema,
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
export type Reservation = z.infer<typeof reservationSchema>;
export type ProblemDetails = z.infer<typeof problemDetailsSchema>;
