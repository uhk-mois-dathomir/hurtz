#!/usr/bin/env node
import { execFileSync } from 'node:child_process';

/**
 * Fails when the committed OpenAPI contract or its generated client differ from
 * what the current backend produces. Run after `pnpm api:client`, which rewrites
 * both. Untracked output counts as a difference, so a first generation is not
 * silently accepted.
 */
const GENERATED_PATHS = ['openapi.json', 'apps/frontend/src/shared/api/generated'];

// Status can report rewritten LF files as modified on Windows with core.autocrlf.
// Compare content against HEAD while still detecting staged and untracked output.
const status = [
  ['diff', '--name-only', 'HEAD', '--', ...GENERATED_PATHS],
  ['ls-files', '--others', '--exclude-standard', '--', ...GENERATED_PATHS],
]
  .map((args) => execFileSync('git', args, { encoding: 'utf8' }).trim())
  .filter(Boolean)
  .join('\n');

if (status === '') {
  console.log('OpenAPI contract and generated client are up to date.');
  process.exit(0);
}

console.error(
  'The generated API contract is out of date. Run `pnpm api:client` and commit the result.\n' +
    'Differing paths:\n' +
    status,
);
process.exit(1);
