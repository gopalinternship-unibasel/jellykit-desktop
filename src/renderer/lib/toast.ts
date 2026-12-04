import type { Toast } from '../../shared/types';

/** How long an ordinary toast stays when nobody points at it or focuses it. */
export const TOAST_MS = 7000;

/** How long a toast with a follow-up action stays: long enough to read it and reach its button. */
export const TOAST_ACTION_MS = 20000;

/**
 * How long a toast stays on its own, or null when it stays until it is dismissed or replaced.
 * Errors are kept, so they cannot vanish unread. A toast with an action gets more time than a
 * plain one but does go: in a narrow window it covers the toolbar's other buttons, and what it
 * offers (a saved file, the library's state) is also on the Downloads and Library pages. The
 * time stops while the pointer or the keyboard focus is on the toast.
 */
export const toastLifetime = (toast: Toast): number | null => (toast.kind === 'error' ? null : toast.action ? TOAST_ACTION_MS : TOAST_MS);
