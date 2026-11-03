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
 * through. Rendered only while a decision is pending, so the dialog owns focus,
 * Escape and the backdrop for exactly as long as the question is open.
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

  return (
    <wa-dialog
      open
      label={tr(title)}
      onwa-hide={() => {
        if (!isPending) onCancel();
      }}
    >
      <div className="wa-stack wa-gap-xs">
        {subject !== undefined && <strong>{subject}</strong>}
        <p className="muted">{tr(description)}</p>
      </div>
      <button
        slot="footer"
        className="wa-brand wa-filled"
        type="button"
        autoFocus
        disabled={isPending}
        onClick={onConfirm}
      >
        {isPending ? tr('Working…') : tr(confirmLabel)}
      </button>
      <button
        slot="footer"
        className="wa-neutral wa-outlined"
        type="button"
        disabled={isPending}
        onClick={onCancel}
      >
        {tr(cancelLabel)}
      </button>
    </wa-dialog>
  );
}
