import { ApiProperty } from '@nestjs/swagger';

import { Branch } from '../entities/branch.entity';

export class BranchResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  name!: string;

  @ApiProperty({ nullable: true })
  address!: string | null;

  @ApiProperty({ nullable: true })
  latitude!: number | null;

  @ApiProperty({ nullable: true })
  longitude!: number | null;

  @ApiProperty()
  isActive!: boolean;

  static fromEntity(this: void, branch: Branch): BranchResponseDto {
    return {
      id: branch.id,
      name: branch.name,
      address: branch.address,
      latitude: branch.latitude,
      longitude: branch.longitude,
      isActive: branch.isActive,
    };
  }
}
