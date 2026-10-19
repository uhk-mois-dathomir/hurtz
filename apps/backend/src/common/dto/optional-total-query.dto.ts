import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';

export class OptionalTotalQueryDto {
  @ApiPropertyOptional({
    type: Boolean,
    default: true,
    description:
      'Set false to omit the exact count; total is null and hasMore indicates another page.',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  includeTotal?: boolean = true;
}
