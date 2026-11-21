import { z } from 'zod';

import {
  CUSTOMER_PHONE_MAX_LENGTH,
  CUSTOMER_PHONE_PATTERN,
  DRIVER_LICENSE_NUMBER_MAX_LENGTH,
  DRIVER_LICENSE_NUMBER_MIN_LENGTH,
  DRIVER_LICENSE_NUMBER_PATTERN,
  MAX_DRIVER_LICENSE_CATEGORIES,
} from '../../customers/dto/update-customer-profile.dto';
import { DriverLicenseCategory } from '../../customers/types/driver-license-category';

export const updateCustomerProfileInput = z
  .object({
    phone: z
      .string()
      .max(CUSTOMER_PHONE_MAX_LENGTH)
      .regex(CUSTOMER_PHONE_PATTERN)
      .nullable()
      .optional(),
    dateOfBirth: z.iso.date().nullable().optional(),
    driverLicenseNumber: z
      .string()
      .min(DRIVER_LICENSE_NUMBER_MIN_LENGTH)
      .max(DRIVER_LICENSE_NUMBER_MAX_LENGTH)
      .regex(DRIVER_LICENSE_NUMBER_PATTERN)
      .nullable()
      .optional(),
    driverLicenseValidUntil: z.iso.date().nullable().optional(),
    driverLicenseCategories: z
      .array(z.enum(DriverLicenseCategory))
      .max(MAX_DRIVER_LICENSE_CATEGORIES)
      .refine((values) => new Set(values).size === values.length, 'Categories must be unique')
      .optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, 'Provide at least one profile field');
