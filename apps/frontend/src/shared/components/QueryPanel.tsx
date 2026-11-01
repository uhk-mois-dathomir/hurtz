import type { ReactNode } from 'react';

import { ErrorPanel } from './ErrorPanel';

interface QueryPanelProps {
  readonly isPending: boolean;
  readonly error: Error | null;
  readonly loadingLabel: string;
  /** Usually `query.refetch`; omitted when the caller cannot repeat the work. */
  readonly onRetry?: () => void;
  readonly isRetrying?: boolean;
  readonly children: ReactNode;
}

/** The loading and error framing every data-backed section repeats. */
export function QueryPanel({
  isPending,
  error,
  loadingLabel,
  onRetry,
  isRetrying,
  children,
}: QueryPanelProps) {
  if (isPending)
    return (
      <div className="panel" role="status">
        {loadingLabel}
      </div>
    );
  if (error !== null) return <ErrorPanel error={error} onRetry={onRetry} isRetrying={isRetrying} />;
  return <>{children}</>;
}
