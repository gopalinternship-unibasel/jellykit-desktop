import { useCallback, useState } from 'react';
import { describeError } from './format';

/**
 * Runs requests to the main process from buttons and switches. A request that fails used to
 * be dropped silently; this keeps its message so the page can show it next to the controls.
 */
export function useAction(): { run: (work: () => Promise<unknown>) => void; error: string | null; dismiss: () => void } {
  const [error, setError] = useState<string | null>(null);
  const run = useCallback((work: () => Promise<unknown>) => {
    setError(null);
    work().catch((e: unknown) => setError(describeError(e)));
  }, []);
  const dismiss = useCallback(() => setError(null), []);
  return { run, error, dismiss };
}
