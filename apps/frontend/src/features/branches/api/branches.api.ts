import { apiFetch } from '../../../shared/api/http';
import { BranchesControllerListActiveResponse } from '../../../shared/api/generated/hurtz.zod';
import { branchSchema, type Branch, type BranchOpeningHours } from '../../../shared/api/types';

/**
 * Declared here rather than taken from the generated contract: `name`, `address`,
 * `latitude`, `longitude` and `isActive` carry no `@ApiProperty` on the backend, so
 * they are missing from openapi.json. See the TODO(contract) notes on
 * CreateBranchDto / UpdateBranchDto; delete these types once they are annotated.
 */
export interface CreateBranchInput {
  readonly name: string;
  readonly address?: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly timeZone?: string;
  readonly openingHours?: readonly BranchOpeningHours[] | null;
}

export interface UpdateBranchInput {
  readonly name?: string;
  readonly address?: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly isActive?: boolean;
  readonly timeZone?: string;
  readonly openingHours?: readonly BranchOpeningHours[] | null;
}

export function getBranches(): Promise<Branch[]> {
  return apiFetch('/api/branches', BranchesControllerListActiveResponse);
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
