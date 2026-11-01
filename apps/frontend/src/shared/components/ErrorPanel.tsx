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
    <div className="error-panel stack-sm" role="alert">
      <p>{described.isLocalized ? described.message : t(described.message)}</p>
      {described.detail !== undefined && (
        <details>
          <summary>{t('Technical detail')}</summary>
          <code>{described.detail}</code>
        </details>
      )}
      {onRetry !== undefined && (
        <button
          className="button button-secondary"
          type="button"
          onClick={onRetry}
          disabled={isRetrying}
        >
          {isRetrying ? t('Retrying…') : t('Try again')}
        </button>
      )}
    </div>
  );
}
