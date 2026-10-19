import { apiFetch } from '../../../shared/api/http';
import {
  CustomersControllerGetMineResponse,
  CustomersControllerUpdateMineBody,
} from '../../../shared/api/generated/hurtz.zod';
import type { z } from 'zod';

export const customerProfileSchema = CustomersControllerGetMineResponse;
export type CustomerProfile = z.infer<typeof customerProfileSchema>;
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
