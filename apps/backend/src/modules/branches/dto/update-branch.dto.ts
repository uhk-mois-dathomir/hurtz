import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

import { CreateBranchDto } from './create-branch.dto';

export class UpdateBranchDto extends PartialType(
  OmitType(CreateBranchDto, ['name', 'address'] as const),
  { skipNullProperties: false },
) {
  @ApiPropertyOptional({
    description: 'New branch name; its identifier stays unchanged',
  })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: 'Wilsonova 300/8, 110 00 Praha 1' })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(240)
  address?: string;

  @ApiPropertyOptional({ description: 'Deactivated branches stay bookable for existing rentals' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
