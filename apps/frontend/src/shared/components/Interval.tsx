import type { ReactNode } from 'react';

interface IntervalProps {
  readonly from: ReactNode;
  readonly to: ReactNode;
}

/** Start and end of a rental, read as one value rather than two fields. */
export function Interval({ from, to }: IntervalProps) {
  return (
    <span className="wa-cluster wa-gap-2xs">
      {from}
      <wa-icon name="arrow-right" className="muted"></wa-icon>
      {to}
    </span>
  );
}
