import { z } from 'zod';

import { problemDetailsSchema } from './types';
import { localizedError } from './localized-error';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Server-side validation messages keyed by property path, when provided. */
    readonly fieldErrors: Readonly<Record<string, readonly string[]>> = {},
    readonly problem?: { code?: string; detail: string; params?: Readonly<Record<string, string | number | boolean>> },
  ) {
    super(message);
  }
  getLocalizedMessage() { return this.problem ? localizedError(this.problem) : this.message; }
}

export async function apiFetch<T>(
  path: string,
  schema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> {
  const response = await request(path, init);
  const body: unknown = await response.json();
  return schema.parse(body);
}

/**
 * For endpoints that answer 204. The response carries no body to validate, but a
 * failure must still surface the Problem Details so forms can mark their fields.
 */
export async function apiSend(path: string, init?: RequestInit): Promise<void> {
  await request(path, init);
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const problem = await readProblemDetails(response);
    throw new ApiError(
      problem?.detail ?? `Request failed with status ${response.status}`,
      response.status,
      problem?.errors ?? {},
      problem ?? undefined,
    );
  }
  return response;
}

async function readProblemDetails(response: Response) {
  try {
    const body: unknown = await response.json();
    const result = problemDetailsSchema.safeParse(body);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
