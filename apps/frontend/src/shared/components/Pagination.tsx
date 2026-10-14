interface PaginationProps {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly onPageChange: (page: number) => void;
}

/** Offset pagination, matching the `{ items, page, limit, total }` envelope. */
export function Pagination({ page, limit, total, onPageChange }: PaginationProps) {
  const lastPage = Math.max(1, Math.ceil(total / limit));
  if (total === 0) return null;

  const firstShown = (page - 1) * limit + 1;
  const lastShown = Math.min(page * limit, total);

  return (
    <div className="card-actions">
      <button
        className="button button-secondary"
        type="button"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        Previous
      </button>
      <span className="muted">
        {firstShown}–{lastShown} of {total}
      </span>
      <button
        className="button button-secondary"
        type="button"
        disabled={page >= lastPage}
        onClick={() => onPageChange(page + 1)}
      >
        Next
      </button>
    </div>
  );
}
