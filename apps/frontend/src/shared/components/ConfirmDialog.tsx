import { useEffect, useRef } from 'react';

import { useT } from '../i18n/translate';

interface ConfirmDialogProps {
  /** A fixed, translatable question. Concrete values belong in `subject`. */
  readonly title: string;
  /** What exactly the action applies to, for example a branch or a photo. */
  readonly subject?: string;
  /** What exactly happens, named concretely enough to decide from. */
  readonly description: string;
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  readonly isPending?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

const DEFAULT_CANCEL_LABEL = 'Keep as it is';

/**
 * The confirmation step every hard-to-reverse administrative action goes
 * through. Rendered only while a decision is pending, so mounting owns the
 * focus move and Escape handling.
 */
export function ConfirmDialog({
  title,
  subject,
  description,
  confirmLabel,
  cancelLabel = DEFAULT_CANCEL_LABEL,
  isPending = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const tr = useT();
  const confirmRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    confirmRef.current?.focus();
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onCancel]);

  return (
    <div className="dialog-backdrop">
      <div
        className="dialog-card stack-md"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-description"
      >
        <h2 id="confirm-dialog-title">{tr(title)}</h2>
        {subject !== undefined && <p className="dialog-subject">{subject}</p>}
        <p id="confirm-dialog-description" className="muted">
          {tr(description)}
        </p>
        <div className="card-actions">
          <button
            className="button button-primary"
            type="button"
            ref={confirmRef}
            disabled={isPending}
            onClick={onConfirm}
          >
            {isPending ? tr('Working…') : tr(confirmLabel)}
          </button>
          <button
            className="button button-secondary"
            type="button"
            disabled={isPending}
            onClick={onCancel}
          >
            {tr(cancelLabel)}
          </button>
        </div>
      </div>
    </div>
  );
}
