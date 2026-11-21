import { QueryFailedError } from 'typeorm';

export const PG_UNIQUE_VIOLATION = '23505';
export const PG_EXCLUSION_VIOLATION = '23P01';

function getDriverError(error: unknown): object | null {
  if (!(error instanceof QueryFailedError)) {
    return null;
  }
  const driverError: unknown = error.driverError;
  return typeof driverError === 'object' && driverError !== null ? driverError : null;
}

/** Check whether a TypeORM QueryFailedError carries a specific PostgreSQL SQLSTATE code. */
export function hasDatabaseErrorCode(error: unknown, code: string): boolean {
  const driverError = getDriverError(error);
  return driverError !== null && 'code' in driverError && driverError.code === code;
}

/** Check whether a query failed on a PostgreSQL exclusion constraint (SQLSTATE 23P01). */
export function isExclusionViolation(error: unknown): boolean {
  return hasDatabaseErrorCode(error, PG_EXCLUSION_VIOLATION);
}

/** Convert only the expected PostgreSQL unique constraint into a domain conflict. */
export function isUniqueConstraintViolation(error: unknown, constraint: string): boolean {
  const driverError = getDriverError(error);
  return (
    driverError !== null &&
    'code' in driverError &&
    driverError.code === PG_UNIQUE_VIOLATION &&
    'constraint' in driverError &&
    driverError.constraint === constraint
  );
}
