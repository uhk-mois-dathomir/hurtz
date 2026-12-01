import { apiFetch } from '../../../shared/api/http';
import {
  CustomersControllerGetMyDriverReadinessResponse,
  CustomersControllerGetMineResponse,
  CustomersControllerUpdateMineBody,
} from '../../../shared/api/generated/hurtz.zod';
import type { z } from 'zod';

export const customerProfileSchema = CustomersControllerGetMineResponse;
export type CustomerProfile = z.infer<typeof customerProfileSchema>;
export const driverReadinessSchema = CustomersControllerGetMyDriverReadinessResponse;
export type DriverReadiness = z.infer<typeof driverReadinessSchema>;
export type DriverReadinessCheck = DriverReadiness['checks'][number]['check'];

export interface RentalDatesInput {
  readonly startAt: string;
  readonly endAt: string;
}

function rentalDatesQuery(dates: RentalDatesInput): string {
  return new URLSearchParams({ startAt: dates.startAt, endAt: dates.endAt }).toString();
}

/** Whether the signed-in customer's profile is complete for the planned rental. */
export function getMyDriverReadiness(dates: RentalDatesInput): Promise<DriverReadiness> {
  return apiFetch(
    `/api/customers/me/driver-readiness?${rentalDatesQuery(dates)}`,
    driverReadinessSchema,
  );
}

export function getCustomerDriverReadiness(
  userId: string,
  dates: RentalDatesInput,
): Promise<DriverReadiness> {
  return apiFetch(
    `/api/customers/${encodeURIComponent(userId)}/driver-readiness?${rentalDatesQuery(dates)}`,
    driverReadinessSchema,
  );
}

export type UpdateCustomerProfileInput = z.infer<typeof CustomersControllerUpdateMineBody>;

export function getMyProfile(): Promise<CustomerProfile> {
  return apiFetch('/api/customers/me', customerProfileSchema);
}

export function updateMyProfile(input: UpdateCustomerProfileInput): Promise<CustomerProfile> {
  return apiFetch('/api/customers/me', customerProfileSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function getCustomerProfile(userId: string): Promise<CustomerProfile> {
  return apiFetch('/api/customers/' + encodeURIComponent(userId), customerProfileSchema);
}

export function updateCustomerProfile(
  userId: string,
  input: UpdateCustomerProfileInput,
): Promise<CustomerProfile> {
  return apiFetch('/api/customers/' + encodeURIComponent(userId), customerProfileSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}
