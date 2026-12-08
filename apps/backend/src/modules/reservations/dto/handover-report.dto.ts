import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { HandoverReport, HandoverStage } from '../entities/handover-report.entity';
import { VehicleInspectionItem } from './vehicle-handover.dto';

/** The customer's own record of the vehicle when taking it over or giving it back. */
export class SubmitHandoverReportDto {
  @ApiProperty({ enum: HandoverStage, enumName: 'HandoverStage' })
  @IsEnum(HandoverStage)
  stage!: HandoverStage;

  /** Odometer reading as the customer sees it on the dashboard. */
  @ApiProperty({ example: 42500 })
  @IsInt()
  @Min(0)
  @Max(2147483647)
  odometerKm!: number;

  /** Fuel or battery level in percent. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  fuelPercent?: number;

  @ApiProperty({
    enum: VehicleInspectionItem,
    enumName: 'VehicleInspectionItem',
    isArray: true,
    description: 'Inspection items the customer confirms as fine.',
  })
  @IsArray()
  @ArrayUnique()
  @IsEnum(VehicleInspectionItem, { each: true })
  checklist!: VehicleInspectionItem[];

  /** Required whenever an inspection item is left unticked. */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  conditionNotes?: string;
}

export class HandoverReportResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: HandoverStage, enumName: 'HandoverStage' })
  stage!: HandoverStage;

  @ApiProperty({ enum: VehicleInspectionItem, enumName: 'VehicleInspectionItem', isArray: true })
  checklist!: VehicleInspectionItem[];

  odometerKm!: number;

  @ApiProperty({ type: Number, nullable: true })
  fuelPercent!: number | null;

  @ApiProperty({ type: String, nullable: true })
  conditionNotes!: string | null;

  createdAt!: Date;

  static fromEntity(this: void, report: HandoverReport): HandoverReportResponseDto {
    return {
      id: report.id,
      stage: report.stage,
      checklist: report.checklist,
      odometerKm: report.odometerKm,
      fuelPercent: report.fuelPercent,
      conditionNotes: report.conditionNotes,
      createdAt: report.createdAt,
    };
  }
}

export class HandoverReportsResponseDto {
  @ApiProperty({ type: [HandoverReportResponseDto] })
  reports!: HandoverReportResponseDto[];

  /** Stages the customer may still report right now; the server decides the time window. */
  @ApiProperty({ enum: HandoverStage, enumName: 'HandoverStage', isArray: true })
  openStages!: HandoverStage[];
}
