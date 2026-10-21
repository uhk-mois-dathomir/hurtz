import type { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  BranchesControllerCreateBody,
  BranchesControllerListActiveResponse,
  BranchesControllerListAllForAdminResponse,
  BranchesControllerUpdateBody,
} from '../../../shared/api/generated/hurtz.zod';
import { branchSchema, type Branch } from '../../../shared/api/types';

export type CreateBranchInput = z.infer<typeof BranchesControllerCreateBody>;
export type UpdateBranchInput = z.infer<typeof BranchesControllerUpdateBody>;

/** Public listing: only branches a customer can currently book from. */
export function getBranches(): Promise<Branch[]> {
  return apiFetch('/api/branches', BranchesControllerListActiveResponse);
}

/** Administration also needs the deactivated ones, otherwise they cannot be restored. */
export function getAllBranches(): Promise<Branch[]> {
  return apiFetch('/api/branches/admin', BranchesControllerListAllForAdminResponse);
}

export function createBranch(input: CreateBranchInput): Promise<Branch> {
  return apiFetch('/api/branches', branchSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Branches are addressed by their current name, not by id. */
export function updateBranch(name: string, input: UpdateBranchInput): Promise<Branch> {
  return apiFetch('/api/branches/' + encodeURIComponent(name), branchSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}
