import { ApiPropertyOptional } from '@nestjs/swagger';

import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class ReservationsPageQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  override limit: number = 100;
}
