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
  if (isPending) return <LoadingPanel label={loadingLabel} />;
  if (error !== null) return <ErrorPanel error={error} onRetry={onRetry} isRetrying={isRetrying} />;
  return <>{children}</>;
}

interface LoadingPanelProps {
  readonly label: string;
}

/** The waiting state, shown wherever a section is still fetching its data. */
export function LoadingPanel({ label }: LoadingPanelProps) {
  return (
    <div className="wa-cluster wa-gap-s" role="status">
      <wa-spinner></wa-spinner>
      <span className="muted">{label}</span>
    </div>
  );
}
