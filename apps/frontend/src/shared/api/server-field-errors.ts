import { describeError } from './describe-error';
import { translateText } from '../i18n/translate';
import { currentLanguage, type Language } from '../i18n/language-store';
import { ApiError } from './http';
import { translateValidationMessage } from '../i18n/validation';

export interface ServerFieldErrors<TName extends string> {
  /** Messages for fields the form actually owns, ready for `setError`. */
  readonly fields: ReadonlyArray<{ readonly name: TName; readonly message: string }>;
  /** Messages that belong to no known field and must stay visible in a summary. */
  readonly unassigned: readonly string[];
}

/**
 * Splits a server validation failure into per-field messages and a remainder.
 * Messages for unknown fields are never dropped: a hidden rejection reason is
 * worse than a slightly redundant summary.
 */
export function splitServerFieldErrors<TName extends string>(
  error: unknown,
  knownFields: readonly TName[],
  language: Language = currentLanguage(),
): ServerFieldErrors<TName> {
  if (!(error instanceof ApiError)) return { fields: [], unassigned: [] };

  const byName = new Map<TName, string[]>();
  const unassigned: string[] = [];

  for (const [path, messages] of Object.entries(error.fieldErrors)) {
    if (messages.length === 0) continue;
    // A nested path such as `openingHours.0.opensAt` belongs to its root field.
    const root = path.split('.')[0] ?? path;
    const owner = knownFields.find((field) => field === path || field === root);
    if (owner === undefined) {
      unassigned.push(...messages);
      continue;
    }
    const existing = byName.get(owner);
    if (existing === undefined) byName.set(owner, [...messages]);
    else existing.push(...messages);
  }

  return {
    fields: [...byName].map(([name, messages]) => ({
      name,
      message: messages.map((message) => translateValidationMessage(message, language)).join('; '),
    })),
    unassigned,
  };
}

/**
 * The message to show outside the form: unmatched validation messages, or the
 * problem detail when nothing could be attributed to a field.
 */
export function summarizeServerError<TName extends string>(
  error: unknown,
  assigned: ServerFieldErrors<TName>,
): string | null {
  if (error === null || error === undefined) return null;
  if (assigned.unassigned.length > 0)
    return assigned.unassigned.map((message) => translateValidationMessage(message)).join('; ');
  if (assigned.fields.length > 0) return null;
  const described = describeError(error);
  return described.isLocalized
    ? described.message
    : translateText(described.message, currentLanguage());
}
