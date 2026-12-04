/**
 * The website this shell runs. The saved copy holds the site's files unchanged; what the
 * window gets is adapted for a desktop app (shared/site-pages.ts, shared/desktop-wording.ts).
 */
export const SITE_HOST = 'jellykit.site';
export const SITE_ORIGIN = `https://${SITE_HOST}`;
export const SITE_HOME = `${SITE_ORIGIN}/`;

/** Custom scheme that serves the shell's own interface (toolbar, library, settings). */
export const SHELL_SCHEME = 'app';
export const SHELL_HOST = 'shell';
export const SHELL_ORIGIN = `${SHELL_SCHEME}://${SHELL_HOST}`;

/** Persistent session partition that holds the site's storage (favorites, recent files, theme). */
export const SITE_PARTITION = 'persist:jellykit-site';
export const SHELL_PARTITION = 'persist:jellykit-shell';

export const TOOLBAR_HEIGHT = 44;

export const APP_NAME = 'Jellykit Desktop';

/**
 * The app's identity on the system (Windows taskbar grouping, macOS bundle identifier). It must
 * match `build.appId` in package.json. It lies under the project's own namespace, not under the
 * site's domain: the app is not made by the site's owner.
 */
export const APP_ID = 'io.github.gopalinternship-unibasel.jellykit-desktop';

/** Where the app's source code, releases and issue tracker live. */
export const REPO_URL = 'https://github.com/gopalinternship-unibasel/jellykit-desktop';
export const RELEASES_URL = `${REPO_URL}/releases`;
export const ISSUES_URL = `${REPO_URL}/issues`;

/** Name of the tool collection, as the app shows it. */
export const SITE_NAME = 'Jellykit';

/**
 * Where people can write about this app, shown on its Contact page: `label` is the text shown,
 * `href` a mailto: or https: address. Problems with the app go to the project's issue tracker.
 */
export const SUPPORT_CONTACT: { label: string; href: string } = { label: 'Report a problem on GitHub', href: ISSUES_URL };

/** Fallback category list, used until the catalog has been read from the site's llms.txt. */
export const CATEGORY_SLUGS = [
  ['images', 'Images'],
  ['pdf', 'PDF'],
  ['data', 'Data'],
  ['developer', 'Developer'],
  ['text', 'Text'],
  ['design', 'Design'],
  ['files', 'Files'],
  ['utilities', 'Utilities'],
  ['business', 'Business'],
  ['social', 'Social'],
  ['security', 'Security'],
  ['media', 'Media'],
] as const;
