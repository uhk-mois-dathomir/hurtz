import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class ReservationsPageQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ['upcoming', 'active', 'history'] })
  @IsOptional()
  @IsIn(['upcoming', 'active', 'history'])
  view?: 'upcoming' | 'active' | 'history';

  @ApiPropertyOptional()
  override limit: number = 100;
}
