#!/usr/bin/env node
import { execFileSync } from 'node:child_process';

/**
 * Fails when the committed OpenAPI contract or its generated client differ from
 * what the current backend produces. Run after `pnpm api:client`, which rewrites
 * both. Untracked output counts as a difference, so a first generation is not
 * silently accepted.
 */
const GENERATED_PATHS = ['openapi.json', 'apps/frontend/src/shared/api/generated'];

const status = execFileSync('git', ['status', '--porcelain', '--', ...GENERATED_PATHS], {
  encoding: 'utf8',
}).trim();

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
