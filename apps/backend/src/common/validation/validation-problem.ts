import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

const PROPERTY_PATH_SEPARATOR = '.';

export interface ValidationProblem {
  /** Flat messages, in declaration order, for the Problem Details `detail`. */
  readonly messages: readonly string[];
  /** Messages keyed by property path, so a client can mark the offending field. */
  readonly errors: Readonly<Record<string, readonly string[]>>;
}

/**
 * Keeps the field names class-validator already knows instead of leaving the
 * client to parse them back out of one concatenated sentence.
 */
export function describeValidationErrors(errors: readonly ValidationError[]): ValidationProblem {
  const messages: string[] = [];
  const byProperty = new Map<string, string[]>();

  const visit = (error: ValidationError, parentPath: string): void => {
    const path =
      parentPath === '' ? error.property : parentPath + PROPERTY_PATH_SEPARATOR + error.property;

    if (error.constraints !== undefined) {
      const constraintMessages = Object.values(error.constraints);
      messages.push(...constraintMessages);
      const existing = byProperty.get(path);
      if (existing === undefined) byProperty.set(path, [...constraintMessages]);
      else existing.push(...constraintMessages);
    }

    for (const child of error.children ?? []) {
      visit(child, path);
    }
  };

  for (const error of errors) {
    visit(error, '');
  }

  return { messages, errors: Object.fromEntries(byProperty) };
}

/**
 * Carries the per-field map alongside the message list the global filter already
 * renders, so the error contract stays backwards compatible.
 */
export class ValidationProblemException extends BadRequestException {
  readonly fieldErrors: Readonly<Record<string, readonly string[]>>;

  constructor(errors: readonly ValidationError[]) {
    const problem = describeValidationErrors(errors);
    super({
      statusCode: 400,
      message: [...problem.messages],
      error: 'Bad Request',
    });
    this.fieldErrors = problem.errors;
  }
}
