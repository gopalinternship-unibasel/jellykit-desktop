import { shortcutLabel } from '../../shared/platform';
import { ENGLISH, languageName } from '../../shared/site-pages';

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Page shown in the site view when a page is neither reachable nor stored. It is the shell's
 * own page, deliberately plain, and uses no scripts beyond a reload button. `language` is the
 * page's language and whether that language is saved on this computer.
 */
export function offlinePageHtml(
  key: string,
  workOffline: boolean,
  platform: string = process.platform,
  language: { code: string; saved: boolean } = { code: ENGLISH, saved: true },
): string {
  const name = languageName(language.code);
  const what = language.saved ? 'this page is' : `the ${name} pages are`;
  const reason = workOffline
    ? `The app is set to work offline, and ${what} not saved on this computer.`
    : `There is no connection right now, and ${what} not saved on this computer.`;
  const next = workOffline
    ? 'Turn off “Work offline” in the Library menu to load it from the site.'
    : language.saved
      ? 'Reconnect and try again.'
      : `Reconnect and try again. To use the ${name} pages without a connection, save them in the offline library (${shortcutLabel('library', platform)}).`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not available offline</title>
<style>
  :root { color-scheme: light dark; --bg: #f4f6fa; --fg: #151a23; --muted: #566073; --line: #cfd6e2; --accent: #2450d3; --accent-fg: #ffffff; }
  @media (prefers-color-scheme: dark) { :root { --bg: #101216; --fg: #e9ecf1; --muted: #98a1b3; --line: #2f3541; --accent: #6f9bff; --accent-fg: #0b1220; } }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body { display: grid; place-items: center; background: var(--bg); color: var(--fg); font: 16px/1.5 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; padding: 24px; }
  main { max-width: 520px; border-left: 4px solid var(--accent); padding: 4px 0 4px 24px; }
  h1 { font-size: 26px; line-height: 1.2; margin: 0 0 12px; font-weight: 650; }
  p { margin: 0 0 12px; color: var(--muted); }
  code { font: inherit; color: var(--fg); overflow-wrap: anywhere; }
  button { margin-top: 12px; font: inherit; font-weight: 600; padding: 10px 18px; border-radius: 6px; border: 1px solid var(--accent); background: var(--accent); color: var(--accent-fg); cursor: pointer; }
  button:focus-visible { outline: 3px solid var(--fg); outline-offset: 2px; }
</style>
</head>
<body>
<main>
  <h1>This page is not available offline</h1>
  <p>${escapeHtml(reason)}</p>
  <p>${escapeHtml(next)}</p>
  <p>Page: <code>${escapeHtml(key)}</code></p>
  <button type="button" onclick="location.reload()">Try again</button>
</main>
</body>
</html>`;
}
