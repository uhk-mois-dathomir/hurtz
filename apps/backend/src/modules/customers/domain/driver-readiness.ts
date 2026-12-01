import { Temporal } from 'temporal-polyfill';

import type { CustomerProfile } from '../entities/customer-profile.entity';
import { DriverLicenseCategory } from '../types/driver-license-category';

export const MIN_DRIVER_AGE_YEARS = 18;

export enum DriverReadinessCheck {
  CONTACT = 'CONTACT',
  AGE = 'AGE',
  LICENCE_NUMBER = 'LICENCE_NUMBER',
  LICENCE_CATEGORY_B = 'LICENCE_CATEGORY_B',
  LICENCE_VALIDITY = 'LICENCE_VALIDITY',
}

export enum DriverReadinessResult {
  OK = 'OK',
  MISSING = 'MISSING',
  /** Present but failing the rule, e.g. too young or a licence expiring before the return. */
  INVALID = 'INVALID',
}

export interface DriverReadinessItem {
  readonly check: DriverReadinessCheck;
  readonly result: DriverReadinessResult;
}

export interface DriverReadiness {
  readonly isReady: boolean;
  readonly checks: readonly DriverReadinessItem[];
}

/** Local calendar dates (YYYY-MM-DD) of the rental, in the business time zone. */
export interface RentalDates {
  readonly startDate: string;
  readonly endDate: string;
}

type ProfileDetails = Pick<
  CustomerProfile,
  | 'phone'
  | 'dateOfBirth'
  | 'driverLicenseNumber'
  | 'driverLicenseValidUntil'
  | 'driverLicenseCategories'
>;

function checkAge(dateOfBirth: string | null, startDate: string): DriverReadinessResult {
  if (dateOfBirth === null) return DriverReadinessResult.MISSING;
  const age = Temporal.PlainDate.from(dateOfBirth).until(Temporal.PlainDate.from(startDate), {
    largestUnit: 'year',
  }).years;
  return age >= MIN_DRIVER_AGE_YEARS ? DriverReadinessResult.OK : DriverReadinessResult.INVALID;
}

function checkValidity(validUntil: string | null, endDate: string): DriverReadinessResult {
  if (validUntil === null) return DriverReadinessResult.MISSING;
  return validUntil >= endDate ? DriverReadinessResult.OK : DriverReadinessResult.INVALID;
}

function present(value: string | null): DriverReadinessResult {
  return value === null || value.trim() === ''
    ? DriverReadinessResult.MISSING
    : DriverReadinessResult.OK;
}

/**
 * Tells a customer before booking whether the profile is complete enough for the
 * hand-over. The licence itself is still checked in person at the branch.
 */
export function evaluateDriverReadiness(
  profile: ProfileDetails | null,
  dates: RentalDates,
): DriverReadiness {
  const categories = profile?.driverLicenseCategories ?? [];
  const checks: DriverReadinessItem[] = [
    { check: DriverReadinessCheck.CONTACT, result: present(profile?.phone ?? null) },
    {
      check: DriverReadinessCheck.AGE,
      result: checkAge(profile?.dateOfBirth ?? null, dates.startDate),
    },
    {
      check: DriverReadinessCheck.LICENCE_NUMBER,
      result: present(profile?.driverLicenseNumber ?? null),
    },
    {
      check: DriverReadinessCheck.LICENCE_CATEGORY_B,
      result:
        categories.length === 0
          ? DriverReadinessResult.MISSING
          : categories.includes(DriverLicenseCategory.B)
            ? DriverReadinessResult.OK
            : DriverReadinessResult.INVALID,
    },
    {
      check: DriverReadinessCheck.LICENCE_VALIDITY,
      result: checkValidity(profile?.driverLicenseValidUntil ?? null, dates.endDate),
    },
  ];
  return {
    isReady: checks.every((item) => item.result === DriverReadinessResult.OK),
    checks,
  };
}
