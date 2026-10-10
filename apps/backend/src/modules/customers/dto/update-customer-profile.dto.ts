import { DriverLicenseCategory } from '../types/driver-license-category';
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

export class UpdateCustomerProfileDto {
  @ApiPropertyOptional({ type: String, format: 'date', nullable: true, example: '2000-05-20' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateOfBirth?: string | null;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true, example: '2030-12-31' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  driverLicenseValidUntil?: string | null;
  @ApiPropertyOptional({ enum: DriverLicenseCategory, isArray: true, example: ['B'] })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(16)
  @ArrayUnique()
  @IsEnum(DriverLicenseCategory, { each: true })
  driverLicenseCategories?: DriverLicenseCategory[];

  @ApiPropertyOptional({ type: String, nullable: true, example: '+420 777 123 456' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  @Matches(/^\+?[0-9][0-9 ()-]{5,30}[0-9]$/)
  phone?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MinLength(5)
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9 -]{3,38}[A-Za-z0-9]$/)
  driverLicenseNumber?: string | null;
}
