import { useT } from '../i18n/translate';

/** Keeps a crafted page number from turning into a huge database offset. */
const MAX_PAGE = 10_000;

interface PaginationProps {
  readonly page: number;
  readonly limit: number;
  readonly total: number | null;
  readonly hasMore: boolean;
  readonly onPageChange: (page: number) => void;
}

/**
 * The page the control moved to. The event carries no detail, so the new value
 * is read off the element that emitted it.
 */
function pageFromEvent(event: Event): number | undefined {
  if (!(event.target instanceof HTMLElement)) return undefined;
  const page: unknown = Reflect.get(event.target, 'page');
  return typeof page === 'number' ? page : undefined;
}

/** Offset pagination, matching the `{ items, page, limit, total }` envelope. */
export function Pagination({ page, limit, total, hasMore, onPageChange }: PaginationProps) {
  const tr = useT();
  if (total === 0 || (total === null && page === 1 && !hasMore)) return null;

  // An envelope without a count only promises whether one more page exists, so
  // the control offers the pages reached so far plus that one.
  const pageCount = total === null ? page + (hasMore ? 1 : 0) : Math.ceil(total / limit);

  return (
    <wa-pagination
      label={tr('Pagination')}
      total={total ?? Math.min(pageCount, MAX_PAGE) * limit}
      page-size={limit}
      page={page}
      with-summary={total !== null}
      hide-single-page
      onwa-page-change={(event: Event) => {
        const next = pageFromEvent(event);
        if (next !== undefined && next <= MAX_PAGE) onPageChange(next);
      }}
    ></wa-pagination>
  );
}
