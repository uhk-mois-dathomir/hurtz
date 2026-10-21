import { z } from 'zod';

/** Mirrors the backend VIN rule: 17 uppercase characters, excluding I, O and Q. */
export const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;

export const CATEGORY_OPTIONS = [
  ['ECONOMY', 'Economy'],
  ['COMPACT', 'Compact'],
  ['SUV', 'SUV'],
  ['VAN', 'Van'],
  ['PREMIUM', 'Premium'],
] as const;

export const TRANSMISSION_OPTIONS = [
  ['MANUAL', 'Manual'],
  ['AUTOMATIC', 'Automatic'],
] as const;

export const FUEL_OPTIONS = [
  ['PETROL', 'Petrol'],
  ['DIESEL', 'Diesel'],
  ['HYBRID', 'Hybrid'],
  ['ELECTRIC', 'Electric'],
] as const;

/** RENTED is owned by the pick-up/return workflow and is never offered for editing. */
export const EDITABLE_STATUS_OPTIONS = [
  ['AVAILABLE', 'Available'],
  ['MAINTENANCE', 'Maintenance'],
  ['INACTIVE', 'Inactive'],
] as const;

export const categoryField = z.enum(['ECONOMY', 'COMPACT', 'SUV', 'VAN', 'PREMIUM']);
export const transmissionField = z.enum(['MANUAL', 'AUTOMATIC']);
export const fuelTypeField = z.enum(['PETROL', 'DIESEL', 'HYBRID', 'ELECTRIC']);
export const editableStatusField = z.enum(['AVAILABLE', 'MAINTENANCE', 'INACTIVE']);

export const vinField = z
  .string()
  .trim()
  .toUpperCase()
  .refine((value) => VIN_PATTERN.test(value), 'VIN must be 17 characters without I, O or Q');

export const integerField = (min: number, max: number, message: string) =>
  z
    .string()
    .refine(
      (value) => Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= max,
      message,
    );

export const decimalField = (min: number, message: string) =>
  z
    .string()
    .refine(
      (value) => value !== '' && Number.isFinite(Number(value)) && Number(value) >= min,
      message,
    );

export const optionalCoordinateField = (bound: number, message: string) =>
  z
    .string()
    .refine(
      (value) =>
        value === '' || (Number.isFinite(Number(value)) && Math.abs(Number(value)) <= bound),
      message,
    );

/** Empty input means "leave the coordinate unchanged", not "set it to zero". */
export function toOptionalNumber(value: string): number | undefined {
  return value === '' ? undefined : Number(value);
}
