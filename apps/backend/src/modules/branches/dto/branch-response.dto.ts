import { ApiProperty } from '@nestjs/swagger';

import { DEFAULT_BUSINESS_TIME_ZONE } from '../../../common/time/time-zone';
import { Branch } from '../entities/branch.entity';
import { BranchOpeningHoursDto } from './branch-opening-hours.dto';

export class BranchResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  name!: string;

  address!: string | null;

  latitude!: number | null;

  longitude!: number | null;

  isActive!: boolean;

  @ApiProperty({ example: 'Europe/Prague' })
  timeZone!: string;

  openingHours!: BranchOpeningHoursDto[] | null;

  afterHoursReturnInstructions!: string | null;

  static fromEntity(this: void, branch: Branch): BranchResponseDto {
    return {
      id: branch.id,
      name: branch.name,
      address: branch.address,
      latitude: branch.latitude,
      longitude: branch.longitude,
      isActive: branch.isActive,
      timeZone: branch.timeZone ?? DEFAULT_BUSINESS_TIME_ZONE,
      openingHours: branch.openingHours ?? null,
      afterHoursReturnInstructions: branch.afterHoursReturnInstructions ?? null,
    };
  }
}
