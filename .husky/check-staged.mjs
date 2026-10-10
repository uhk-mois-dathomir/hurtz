import { execFileSync, spawnSync } from 'node:child_process';

const files = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], {
  encoding: 'utf8',
})
  .split('\0')
  .filter(Boolean);

if (files.length === 0) process.exit(0);

function runPnpm(args) {
  const result = spawnSync('corepack', ['pnpm', ...args], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

runPnpm(['exec', 'prettier', '--check', '--ignore-unknown', '--', ...files]);

const sharedFiles = new Set([
  'package.json',
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
  'tsconfig.base.json',
  '.prettierrc.json',
]);
const hasAppChanges = files.some((file) => file.startsWith('apps/'));
const checkBoth =
  files.includes('tsconfig.base.json') ||
  (!hasAppChanges && files.some((file) => sharedFiles.has(file)));

for (const app of ['backend', 'frontend']) {
  if (checkBoth || files.some((file) => file.startsWith(`apps/${app}/`))) {
    runPnpm(['--filter', `@hurtz/${app}`, 'lint']);
    runPnpm(['--filter', `@hurtz/${app}`, 'typecheck']);
  }
}
