import { Component, type ReactNode } from 'react';
import { useT } from '../i18n/translate';

interface BoundaryProps {
  readonly children: ReactNode;
  readonly tr: (value: string) => string;
}
class RenderBoundary extends Component<BoundaryProps, { hasError: boolean }> {
  override state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  override render() {
    if (!this.state.hasError) return this.props.children;
    const { tr } = this.props;
    return (
      <main className="page-container">
        <wa-card>
          <div className="wa-stack wa-gap-m">
            <h1>{tr('Unexpected application error')}</h1>
            <p>{tr('This page could not be displayed. Reload the application to continue.')}</p>
            <div className="wa-cluster wa-gap-s">
              <button
                className="wa-brand wa-accent"
                type="button"
                onClick={() => window.location.reload()}
              >
                {tr('Reload application')}
              </button>
              <a className="wa-button wa-neutral wa-outlined" href="/about">
                {tr('Back to home')}
              </a>
            </div>
          </div>
        </wa-card>
      </main>
    );
  }
}
export function ApplicationErrorBoundary({ children }: { readonly children: ReactNode }) {
  const tr = useT();
  return <RenderBoundary tr={tr}>{children}</RenderBoundary>;
}
