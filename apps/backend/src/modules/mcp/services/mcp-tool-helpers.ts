import { z } from 'zod';

import type { McpExecutionResult } from './mcp.service';

export interface McpToolAnnotations {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint?: boolean;
}

export const MCP_ANNOTATIONS = {
  readOnlyIdempotent: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
  },
  readOnly: {
    readOnlyHint: true,
    destructiveHint: false,
  },
  writeCreate: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
  },
  writeDestructive: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
  },
  writeDestructiveIdempotent: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
  },
} as const satisfies Record<string, McpToolAnnotations>;

export const emptyObjectInput = z.object({}).strict();

/** Wrap a structured payload into the standard MCP text + structuredContent result. */
export function jsonResult(key: string, value: unknown): McpExecutionResult {
  return {
    text: JSON.stringify(value),
    structuredContent: { [key]: value },
  };
}
