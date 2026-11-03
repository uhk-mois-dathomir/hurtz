import { Link } from 'react-router-dom';

import { useT } from '../i18n/translate';

interface BackLinkProps {
  readonly to: string;
  /** English source label, for example `Back to fleet`. */
  readonly label: string;
}

/** The way back out of a detail page, one step up the hierarchy. */
export function BackLink({ to, label }: BackLinkProps) {
  const tr = useT();
  return (
    <Link className="wa-cluster wa-gap-2xs" to={to}>
      <wa-icon name="arrow-left"></wa-icon>
      {tr(label)}
    </Link>
  );
}
