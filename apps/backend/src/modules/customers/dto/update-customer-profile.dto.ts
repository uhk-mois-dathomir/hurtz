import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class UpdateCustomerProfileDto {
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
