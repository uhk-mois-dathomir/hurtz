import { ApiProperty } from '@nestjs/swagger';

import { BranchOpeningHoursDto } from './branch-opening-hours.dto';
import { Branch } from '../entities/branch.entity';

export class BranchResponseDto {
  @ApiProperty({ type: [BranchOpeningHoursDto], nullable: true }) openingHours!:
    BranchOpeningHoursDto[] | null;
  @ApiProperty({ type: String, nullable: true })
  afterHoursReturnInstructions!: string | null;

  @ApiProperty({ example: 'Europe/Prague' }) timeZone!: string;

  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  address!: string | null;

  @ApiProperty({ type: Number, nullable: true })
  latitude!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  longitude!: number | null;

  @ApiProperty()
  isActive!: boolean;

  static fromEntity(this: void, branch: Branch): BranchResponseDto {
    return {
      id: branch.id,
      openingHours: branch.openingHours ?? null,
      afterHoursReturnInstructions: branch.afterHoursReturnInstructions ?? null,
      timeZone: branch.timeZone ?? 'Europe/Prague',
      name: branch.name,
      address: branch.address,
      latitude: branch.latitude,
      longitude: branch.longitude,
      isActive: branch.isActive,
    };
  }
}
