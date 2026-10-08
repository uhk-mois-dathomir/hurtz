/** Modern VIN: 17 uppercase letters/digits, excluding I, O and Q. */
export const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;

export function normalizeVin(value: string): string {
  return value.trim().toUpperCase();
}
