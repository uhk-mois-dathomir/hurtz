import { z } from 'zod';

const MAX_AMOUNT = 99_999_999.99;
const DECIMAL_AMOUNT = /^(?:\d+(?:[.,]\d{1,2})?|[.,]\d{1,2})$/;

/** Normalize decimal commas before callers convert validated form strings to numbers. */
export function moneyInput(minimum: number, message: string) {
  return z
    .string()
    .trim()
    .regex(DECIMAL_AMOUNT, 'Enter a number with at most two decimal places')
    .transform((value) => value.replace(',', '.'))
    .refine((value) => Number(value) >= minimum && Number(value) <= MAX_AMOUNT, message);
}
