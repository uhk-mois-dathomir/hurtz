import { MAX_PAGE } from './pagination';
import { ApiProperty } from '@nestjs/swagger';

export class PaginatedResponseDto<T> {
  @ApiProperty({ type: 'array', items: { type: 'object' } })
  items!: T[];

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty({ type: Number, nullable: true })
  total!: number | null;

  @ApiProperty()
  hasMore!: boolean;
}

export function toPage<T>(
  items: T[],
  total: number | null,
  page: number,
  limit: number,
): PaginatedResponseDto<T> {
  return {
    items: items.slice(0, limit),
    total,
    page,
    limit,
    hasMore: page < MAX_PAGE && (total === null ? items.length > limit : page * limit < total),
  };
}

/** Avoid an exact count when the page proves its total, or the caller only
 * needs navigation. In count-free mode load must fetch one extra row. */
export async function loadPage<T>(
  load: () => Promise<T[]>,
  count: () => Promise<number>,
  page: number,
  limit: number,
  includeTotal = true,
): Promise<PaginatedResponseDto<T>> {
  const items = await load();
  const canInferTotal = items.length < limit && (page === 1 || items.length > 0);
  const total = !includeTotal
    ? null
    : canInferTotal
      ? (page - 1) * limit + items.length
      : await count();
  return toPage(items, total, page, limit);
}
