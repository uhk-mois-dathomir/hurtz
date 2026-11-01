import { ZodError } from 'zod';

import { ApiError } from './http';

export interface DescribedError {
  /** Wording a non-technical user can act on. */
  readonly message: string;
  /** True when the message is already in the viewer's language. */
  readonly isLocalized: boolean;
  /** Raw text kept for diagnostics; never the whole story shown on its own. */
  readonly detail?: string;
}

export const CONTRACT_MISMATCH_MESSAGE =
  'The server answered in a format this version of the application does not understand.';
export const NETWORK_FAILURE_MESSAGE =
  'The server could not be reached. Check your connection and try again.';
export const UNKNOWN_FAILURE_MESSAGE = 'Something went wrong while loading this section.';

/**
 * Keeps technical failures out of the interface. A server Problem Details
 * message is already localized and is shown as it is; a schema or transport
 * failure is replaced by a translatable phrase and demoted to a diagnostic
 * detail.
 */
export function describeError(error: unknown): DescribedError {
  if (error instanceof ApiError) {
    return { message: error.getLocalizedMessage(), isLocalized: true };
  }
  if (error instanceof ZodError) {
    return { message: CONTRACT_MISMATCH_MESSAGE, isLocalized: false, detail: error.message };
  }
  if (error instanceof TypeError) {
    return { message: NETWORK_FAILURE_MESSAGE, isLocalized: false, detail: error.message };
  }
  if (error instanceof Error) {
    return { message: UNKNOWN_FAILURE_MESSAGE, isLocalized: false, detail: error.message };
  }
  return { message: UNKNOWN_FAILURE_MESSAGE, isLocalized: false };
}
