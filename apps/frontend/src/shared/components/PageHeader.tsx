import type { ReactNode } from 'react';

interface PageHeaderProps {
  readonly title: string;
  readonly description?: string;
  /** Primary actions for the page, placed opposite the title. */
  readonly children?: ReactNode;
}

/** The heading block every page opens with: what this is, and what you can do. */
export function PageHeader({ title, description, children }: PageHeaderProps) {
  return (
    <header className="page-header">
      <div className="page-header-text">
        <h1>{title}</h1>
        {description !== undefined && <p className="muted">{description}</p>}
      </div>
      {children !== undefined && <div className="wa-cluster wa-gap-s">{children}</div>}
    </header>
  );
}
