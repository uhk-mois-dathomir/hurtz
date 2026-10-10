import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
export class VerifyDriverLicenseDto {
  @ApiProperty() @IsBoolean() verified!: boolean;
}
