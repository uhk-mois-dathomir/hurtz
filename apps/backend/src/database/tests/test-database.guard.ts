import dataSource from '../data-source';

/** Destructive fixtures are allowed only against an explicitly isolated database. */
export function assertSafeE2eDatabase(): void {
  const databaseName = dataSource.options.database;
  if (
    databaseName !== 'hurtz_test' ||
    process.env.HURTZ_E2E_ALLOW_DESTRUCTIVE_TESTS !== 'true'
  ) {
    throw new Error(
      'Refusing destructive e2e tests: set DB_NAME=hurtz_test and ' +
        'HURTZ_E2E_ALLOW_DESTRUCTIVE_TESTS=true.',
    );
  }
}
