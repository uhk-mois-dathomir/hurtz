import { useT } from '../i18n/translate';
const MAX_PAGE = 10_000;

interface PaginationProps {
  readonly page: number;
  readonly limit: number;
  readonly total: number | null;
  readonly hasMore: boolean;
  readonly onPageChange: (page: number) => void;
}

/** Offset pagination, matching the `{ items, page, limit, total }` envelope. */
export function Pagination({ page, limit, total, hasMore, onPageChange }: PaginationProps) {
  const tr = useT();
  const lastPage = Math.max(1, Math.ceil((total ?? 0) / limit));
  if (total === 0 || (total === null && page === 1 && !hasMore)) return null;

  const firstShown = (page - 1) * limit + 1;
  const lastShown = Math.min(page * limit, total ?? page * limit);

  return (
    <div className="card-actions">
      <button
        className="button button-secondary"
        type="button"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        {tr('Previous')}
      </button>
      <span className="muted">
        {total === null
          ? `${tr('Page')} ${page}`
          : `${firstShown}–${lastShown} ${tr('of')} ${total}`}
      </span>
      <button
        className="button button-secondary"
        type="button"
        disabled={!hasMore || page >= MAX_PAGE || (total !== null && page >= lastPage)}
        onClick={() => onPageChange(page + 1)}
      >
        {tr('Next')}
      </button>
    </div>
  );
}
