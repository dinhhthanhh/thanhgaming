import { AlertCircle, Loader2, RotateCcw } from 'lucide-react';

export interface AttemptFeedbackProps {
  readonly isSubmitting: boolean;
  readonly submitError?: string | null;
  readonly onRetrySubmit?: () => void;
}

export function AttemptFeedback({
  isSubmitting,
  submitError,
  onRetrySubmit,
}: AttemptFeedbackProps) {
  if (isSubmitting) {
    return (
      <p
        role="status"
        className="flex items-center justify-center gap-2 rounded-xl bg-indigo-500/15 p-3 text-sm text-indigo-200"
      >
        <Loader2 className="size-4 animate-spin" /> Đang gửi kết quả…
      </p>
    );
  }
  if (!submitError) return null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-sm text-rose-200"
    >
      <span className="inline-flex items-center gap-2">
        <AlertCircle className="size-4 shrink-0" />
        {submitError}
      </span>
      {onRetrySubmit && (
        <button
          type="button"
          onClick={onRetrySubmit}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-rose-600 px-3 font-bold text-white hover:bg-rose-500"
        >
          <RotateCcw className="size-4" /> Thử gửi lại
        </button>
      )}
    </div>
  );
}
