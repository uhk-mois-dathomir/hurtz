import { IsOptional, IsString, MaxLength } from 'class-validator';
export class ReportAfterHoursReturnDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}
