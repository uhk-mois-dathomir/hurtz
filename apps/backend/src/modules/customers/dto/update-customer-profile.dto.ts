import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

import { DriverLicenseCategory } from '../types/driver-license-category';

export const CUSTOMER_PHONE_MAX_LENGTH = 32;
export const CUSTOMER_PHONE_PATTERN = /^\+?[0-9][0-9 ()-]{5,30}[0-9]$/;
export const DRIVER_LICENSE_NUMBER_MIN_LENGTH = 5;
export const DRIVER_LICENSE_NUMBER_MAX_LENGTH = 40;
export const DRIVER_LICENSE_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 -]{3,38}[A-Za-z0-9]$/;
export const MAX_DRIVER_LICENSE_CATEGORIES = 16;

export class UpdateCustomerProfileDto {
  @ApiPropertyOptional({ format: 'date', example: '2000-05-20' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateOfBirth?: string | null;

  @ApiPropertyOptional({ example: '+420 777 123 456' })
  @IsOptional()
  @IsString()
  @MaxLength(CUSTOMER_PHONE_MAX_LENGTH)
  @Matches(/^\+?[0-9][0-9 ()-]{5,30}[0-9]$/)
  phone?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(DRIVER_LICENSE_NUMBER_MIN_LENGTH)
  @MaxLength(DRIVER_LICENSE_NUMBER_MAX_LENGTH)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9 -]{3,38}[A-Za-z0-9]$/)
  driverLicenseNumber?: string | null;

  @ApiPropertyOptional({ format: 'date', example: '2030-12-31' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  driverLicenseValidUntil?: string | null;

  @ApiPropertyOptional({ example: ['B'] })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(16)
  @ArrayUnique()
  @IsEnum(DriverLicenseCategory, { each: true })
  driverLicenseCategories?: DriverLicenseCategory[];
}
