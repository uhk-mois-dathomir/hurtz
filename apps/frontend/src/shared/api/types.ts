import { z } from 'zod';

import {
  AuthControllerMeResponse,
  BranchesControllerListActiveResponseItem,
  FleetControllerGetByIdResponse,
  FleetControllerListResponse,
  ReservationsControllerCreateResponse,
  ReservationsControllerFindAvailableResponse,
  ReservationsControllerFindByCustomerResponse,
  ReservationsControllerFindForAdminResponse,
  ReservationsControllerQuoteResponse,
  VehiclesControllerGetByIdResponse,
} from './generated/hurtz.zod';

/**
 * The published OpenAPI contract is the single source of truth: these schemas are
 * generated from it by `pnpm api:client`, so a backend DTO change breaks the
 * typecheck here instead of surfacing as a runtime parse error in the browser.
 * Run `pnpm api:check` to verify the committed output is current.
 */
export const vehicleSchema = VehiclesControllerGetByIdResponse;
export const fleetVehicleSchema = FleetControllerGetByIdResponse;
export const branchSchema = BranchesControllerListActiveResponseItem;
export const authUserSchema = AuthControllerMeResponse;
export const reservationQuoteSchema = ReservationsControllerQuoteResponse;
export const reservationSchema = ReservationsControllerCreateResponse;

export const availabilityPageSchema = ReservationsControllerFindAvailableResponse;
export const fleetPageSchema = FleetControllerListResponse;
export const myReservationsPageSchema = ReservationsControllerFindByCustomerResponse;
export const adminReservationsPageSchema = ReservationsControllerFindForAdminResponse;

/** Enumerations are inlined per endpoint by the generator; name them once here. */
export const vehicleCategorySchema = z.enum(['ECONOMY', 'COMPACT', 'SUV', 'VAN', 'PREMIUM']);
export const transmissionSchema = z.enum(['MANUAL', 'AUTOMATIC']);
export const fuelTypeSchema = z.enum(['PETROL', 'DIESEL', 'HYBRID', 'ELECTRIC']);
export const vehicleStatusSchema = z.enum(['AVAILABLE', 'RENTED', 'MAINTENANCE', 'INACTIVE']);
export const reservationStatusSchema = z.enum(['CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']);
export const reservationPaymentStatusSchema = z.enum([
  'UNPAID',
  'PARTIALLY_PAID',
  'PAID',
  'OVERPAID',
  'NOTHING_DUE',
]);

/** Shape shared by every list endpoint. */
export interface Page<T> {
  readonly items: T[];
  readonly page: number;
  readonly limit: number;
  readonly total: number | null;
  readonly hasMore: boolean;
}

/** The error envelope is a cross-cutting contract, not a generated DTO. */
export const problemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string(),
  code: z.string().optional(),
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  instance: z.string(),
  requestId: z.string().optional(),
  /** Validation messages keyed by property path, e.g. `openingHours.0.opensAt`. */
  errors: z.record(z.string(), z.array(z.string())).optional(),
});

export type VehicleCategory = z.infer<typeof vehicleCategorySchema>;
export type Transmission = z.infer<typeof transmissionSchema>;
export type FuelType = z.infer<typeof fuelTypeSchema>;
export type VehicleStatus = z.infer<typeof vehicleStatusSchema>;
export type ReservationStatus = z.infer<typeof reservationStatusSchema>;
export type Vehicle = z.infer<typeof vehicleSchema>;
/** Catalog rows carry the first photo; vehicle detail does not. */
export type VehicleListItem = z.infer<typeof availabilityPageSchema>['items'][number];
export type VehicleThumbnail = VehicleListItem['thumbnail'];
export type FleetVehicle = z.infer<typeof fleetVehicleSchema>;
export type Branch = z.infer<typeof branchSchema>;
export type BranchOpeningHours = NonNullable<Branch['openingHours']>[number];
export type AuthUser = z.infer<typeof authUserSchema>;
export type ReservationQuote = z.infer<typeof reservationQuoteSchema>;
export type Reservation = z.infer<typeof reservationSchema>;
export type ReservationBalance = Reservation['balance'];
export type ReservationPaymentStatus = z.infer<typeof reservationPaymentStatusSchema>;
export type MyReservation = z.infer<typeof myReservationsPageSchema>['items'][number];
export type ProblemDetails = z.infer<typeof problemDetailsSchema>;

// The generated enums are structurally identical to the named ones above; if the
// backend adds or renames a value, these assignments stop compiling.
type AssertAssignable<TExpected, TActual extends TExpected> = TActual;
export type VehicleCategoryMatchesContract = AssertAssignable<VehicleCategory, Vehicle['category']>;
export type VehicleStatusMatchesContract = AssertAssignable<VehicleStatus, FleetVehicle['status']>;
export type ReservationStatusMatchesContract = AssertAssignable<
  ReservationStatus,
  Reservation['status']
>;
export type ReservationPaymentStatusMatchesContract = AssertAssignable<
  ReservationPaymentStatus,
  ReservationBalance['paymentStatus']
>;
