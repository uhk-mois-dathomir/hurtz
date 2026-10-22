import type { ReactNode } from 'react';
import { ApiError } from '../api/http';

interface QueryPanelProps {
  readonly isPending: boolean;
  readonly error: Error | null;
  readonly loadingLabel: string;
  readonly children: ReactNode;
}

/** The loading and error framing every data-backed section repeats. */
export function QueryPanel({ isPending, error, loadingLabel, children }: QueryPanelProps) {
  if (isPending) return <div className="panel">{loadingLabel}</div>;
  if (error !== null)
    return (
      <div className="error-panel">
        {error instanceof ApiError ? error.getLocalizedMessage() : error.message}
      </div>
    );
  return <>{children}</>;
}
