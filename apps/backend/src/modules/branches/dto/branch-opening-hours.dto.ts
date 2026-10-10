import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Matches, Max, Min } from 'class-validator';

export class BranchOpeningHoursDto {
  @ApiProperty({ minimum: 1, maximum: 7, description: 'ISO weekday: Monday = 1, Sunday = 7' })
  @IsInt()
  @Min(1)
  @Max(7)
  dayOfWeek!: number;

  @ApiProperty({ example: '08:00' })
  @Matches(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/)
  opensAt!: string;

  @ApiProperty({
    example: '18:00',
    description: '24:00 is allowed; overnight periods must be split across days',
  })
  @Matches(/^(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/)
  closesAt!: string;
}
