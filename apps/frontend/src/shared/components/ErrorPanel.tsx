import { describeError } from '../api/describe-error';
import { useT } from '../i18n/translate';

interface ErrorPanelProps {
  readonly error: unknown;
  /** Rendered as a retry button when the caller can repeat the failed work. */
  readonly onRetry?: () => void;
  readonly isRetrying?: boolean;
}

/** One failure presentation: readable message, optional retry, hidden detail. */
export function ErrorPanel({ error, onRetry, isRetrying = false }: ErrorPanelProps) {
  const t = useT();
  const described = describeError(error);

  return (
    <wa-callout variant="danger" role="alert">
      <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
      <div className="wa-stack wa-gap-xs">
        <p>{described.isLocalized ? described.message : t(described.message)}</p>
        {described.detail !== undefined && (
          <wa-details summary={t('Technical detail')}>
            <code className="wrap-anywhere">{described.detail}</code>
          </wa-details>
        )}
        {onRetry !== undefined && (
          <button
            className="wa-outlined wa-danger wa-size-s"
            type="button"
            onClick={onRetry}
            disabled={isRetrying}
          >
            <wa-icon name="rotate-right"></wa-icon>
            <span>{isRetrying ? t('Retrying…') : t('Try again')}</span>
          </button>
        )}
      </div>
    </wa-callout>
  );
}
