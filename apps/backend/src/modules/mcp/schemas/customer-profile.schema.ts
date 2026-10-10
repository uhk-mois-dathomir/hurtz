import { z } from 'zod';
import { DriverLicenseCategory } from '../../customers/types/driver-license-category';

export const updateCustomerProfileInput = z
  .object({
    phone: z
      .string()
      .max(32)
      .regex(/^\+?[0-9][0-9 ()-]{5,30}[0-9]$/)
      .nullable()
      .optional(),
    dateOfBirth: z.iso.date().nullable().optional(),
    driverLicenseNumber: z
      .string()
      .min(5)
      .max(40)
      .regex(/^[A-Za-z0-9][A-Za-z0-9 -]{3,38}[A-Za-z0-9]$/)
      .nullable()
      .optional(),
    driverLicenseValidUntil: z.iso.date().nullable().optional(),
    driverLicenseCategories: z
      .array(z.enum(DriverLicenseCategory))
      .max(16)
      .refine((values) => new Set(values).size === values.length, 'Categories must be unique')
      .optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, 'Provide at least one profile field');
