import { z } from 'zod';

import { problemDetailsSchema } from './types';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Server-side validation messages keyed by property path, when provided. */
    readonly fieldErrors: Readonly<Record<string, readonly string[]>> = {},
  ) {
    super(message);
  }
}

export async function apiFetch<T>(
  path: string,
  schema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> {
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
    );
  }

  const body: unknown = await response.json();
  return schema.parse(body);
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
