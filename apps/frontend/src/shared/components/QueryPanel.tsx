import type { ReactNode } from 'react';

interface QueryPanelProps {
  readonly isPending: boolean;
  readonly error: Error | null;
  readonly loadingLabel: string;
  readonly children: ReactNode;
}

/** The loading and error framing every data-backed section repeats. */
export function QueryPanel({ isPending, error, loadingLabel, children }: QueryPanelProps) {
  if (isPending) return <div className="panel">{loadingLabel}</div>;
  if (error !== null) return <div className="error-panel">{error.message}</div>;
  return <>{children}</>;
}
