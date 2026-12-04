/** Shown in place of a page or section whose data could not be read from the main process. */
export function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div className="empty" role="alert">
      <p>{what} could not be read.</p>
      <button type="button" className="btn btn--small load-error__retry" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

/** The message of a button or switch whose request failed, with a way to put it away. */
export function ActionError({ error, onDismiss }: { error: string | null; onDismiss: () => void }) {
  if (!error) return null;
  return (
    <p className="notice notice--bad action-error" role="alert">
      <span>That did not work: {error}</span>
      <button type="button" className="text-btn" onClick={onDismiss}>
        Dismiss
      </button>
    </p>
  );
}
