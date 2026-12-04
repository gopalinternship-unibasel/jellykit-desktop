/**
 * Colours of the shell's own chrome. The main process needs two of them for the native
 * caption buttons; the interface reads the full set from CSS variables with the same values
 * (src/renderer/styles/app.css, the :root and [data-theme='light'] blocks).
 */
export const SHELL_COLORS = {
  dark: { chrome: '#14171c', chromeText: '#e9ecf1', window: '#101216' },
  light: { chrome: '#e9edf3', chromeText: '#151a23', window: '#f4f6fa' },
} as const;

/** Background the site paints, used while a page is loading to avoid a white flash. */
export const SITE_BACKGROUND = { dark: '#101010', light: '#f4f0e8' } as const;

export type ThemeName = keyof typeof SHELL_COLORS;
