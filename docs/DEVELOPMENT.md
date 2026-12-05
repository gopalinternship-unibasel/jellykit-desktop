# Developing Jellykit Desktop

How to build, test and release the app, and how it works inside. For installing and using it,
see the [README](../README.md).

The app is an Electron shell around [jellykit.site](https://jellykit.site/). It opens the site's
pages at their real address in a sandboxed view, keeps a copy of them in the user's profile
(English always, other languages when the user wants them), and adds what a desktop app is
expected to have: menus, file opening, a downloads folder, permission prompts, a chooser for
screen recording, and its own Settings, Privacy, About and Contact pages. The site's code is not
part of this repository's code or of the packages. The app downloads it at run time: the English
pages as one pack from this repository's `offline-pack` release (see "The English pack" below),
everything else from the site, as a browser does.

## Requirements

- Node.js 24 (`.nvmrc`) and npm.
- Windows 10 or 11, macOS 13 or later, or a 64-bit Linux desktop to run the app from source.
- Packages for a system are built on that system: Windows packages on Windows, macOS packages on
  a Mac, Linux packages on Linux (the `.rpm` also needs `rpmbuild`, from the `rpm` package on
  Debian and Ubuntu). The release workflow does all of them on GitHub's runners.

## Commands

```sh
npm ci
npm start
```

| Command | What it does |
| --- | --- |
| `npm start` | Builds and starts the app from source. |
| `npm run build` | Builds the main process and preloads (esbuild) and the shell interface (Vite) into `out/`, and writes `out/THIRD_PARTY_NOTICES.txt` with the licence of every package the bundles contain (the packages ship it in their `resources` folder). |
| `npm run typecheck` | Type-checks all TypeScript. |
| `npm test` | Unit tests: cache, downloader, request handler, desktop wording (for each system), shortcuts and texts per system, helpers. |
| `npm run e2e` | End-to-end checks in the real app against the real site (see below). |
| `npm run dist:win`, `dist:mac`, `dist:linux` | Packages for one system in `release/`. |
| `npm run dist:dir` | The packaged app only, without installer, in `release/<system>-unpacked/` (on a Mac `release/mac*/`). |
| `npm run icon` | Regenerates `build/icon.png`, `build/icon-mac.png` (with the margin macOS icons have) and `build/icon.ico`. |
| `node scripts/site-pack.mjs --out <folder>` | Saves the English pages of the live site with the app's own download code and writes the English pack and `pack-en.json` into the folder, as the offline-pack workflow does. `--live-build` prints the build the site runs now. |

On Windows, close the app first if it was started from `release/win-unpacked`: its files are
locked while it runs, and a build then fails after deleting the unlocked ones. If the build stops
with `EBUSY` on the new exe (a virus scanner reading the fresh file), run it again.

What each system gets (`build` in `package.json`):

| System | Packages | Notes |
| --- | --- | --- |
| Windows | NSIS installer and zip, x64 | Per-user install by default (all users optional, with administrator rights), folder can be changed. Not code-signed. |
| macOS | dmg, arm64 and x64 | Signed ad hoc (`mac.identity "-"`), because Apple silicon does not start unsigned code and the Electron fuses change the binary after signing. Not notarized: there is no Apple Developer ID. |
| Linux | AppImage, deb, rpm, x64 | The deb and rpm install an AppArmor profile, so Chromium's sandbox works on Ubuntu 23.10 and later; the release workflow fails when the installed deb runs without it. The rpm has its own after-remove script (`build/linux/rpm-after-remove.tpl`), so that installing a new version over an old one keeps the `jellykit-desktop` command. The AppImage uses electron-builder's static runtime (`toolsets.appimage` 1.0.3, marked beta there; no libfuse2 needed); its launcher adds `--no-sandbox` by itself when user namespaces are blocked. |

## End-to-end checks

`npm run e2e` runs `tests/e2e/run.mjs`: the desktop features (wording among them), the start
page, saving the English pages, every saved page with the network cut (each must load, report
no error and show no website wording), and the update path. `node tests/e2e/run.mjs --quick` runs
the first two only. They use throw-away profiles in `.e2e/`.

The English pages come from the English pack on GitHub. To test with a pack of your own (before
the release has one, or to test a pack format change), write one and serve its folder over HTTP,
then pass its address with `--pack-url`:

```sh
node scripts/site-pack.mjs --out .e2e/pack
npx http-server .e2e/pack -p 8789 -a 127.0.0.1   # or any static file server
node tests/e2e/run.mjs --pack-url http://127.0.0.1:8789
```

The update check needs a pack of the site's current version, since the app waits for one.

They can test a packaged build too:

```sh
node tests/e2e/run.mjs --exe "release/win-unpacked/Jellykit Desktop.exe"
node tests/e2e/run.mjs --exe "release/mac-arm64/Jellykit Desktop.app/Contents/MacOS/Jellykit Desktop"
xvfb-run -a node tests/e2e/run.mjs --exe release/linux-unpacked/jellykit-desktop
```

A packaged program is started with Chromium's sandbox on, as a user starts it. On Ubuntu 23.10
and later the unpacked Linux app cannot use the sandbox, because AppArmor blocks the user
namespaces it needs and only the `.deb` and `.rpm` install a profile that allows them. Run the
checks there with `JELLYKIT_E2E_NO_SANDBOX=1` (`release-smoke.mjs` takes `--app-arg --no-sandbox`
instead), allow the namespaces first with
`sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`, or test the installed `.deb`
(`/opt/Jellykit Desktop/jellykit-desktop`).

`tests/e2e/release-smoke.mjs` is the check the release workflow runs on every package it starts:
it starts the packaged app with a fresh profile, checks that the site loads in desktop wording and
that a tool page opens, and, unless `--no-sync` is given, saves the English pages from the
English pack once (none of them may come from the site) and starts the app again with the network
cut. Its header lists the options (among them `--pack-url` for a pack of your own, `--language`
to add one language from the site and open it offline,
`--expect-sandbox`, which fails the run when the app runs without Chromium's sandbox, and
`--appimage-fuse`, which starts an AppImage through FUSE instead of unpacking it). Screenshots,
the app's fault log and a `summary.json` go to the folder given with `--out`; the release
workflow uploads them as artifacts, without the throw-away profile and its offline copy.

Checks that need something a system does not offer are reported as skipped, with the reason:
the camera and screen recording on a Mac without the permission, and the app's own recording
chooser under Wayland. The system-sound part of the recording check runs on Windows only, and
`tests/e2e/probe-print.mjs` (the print dialog) is Windows only.

More probes, each described in its header: `probe-home.mjs` (the first page in six states),
`probe-wording.mjs`, `probe-tool.mjs`, `probe-popup.mjs`, `probe-media.mjs`,
`probe-code-cache.mjs`, `upgrade-cache.mjs`, and `look-*.mjs` for screenshots.

Three environment variables exist for these checks and also work in packaged builds:
`JELLYKIT_USER_DATA` points the app at another profile folder, `JELLYKIT_FORCE_OFFLINE=1`
makes it behave as if the network were gone, and `JELLYKIT_PACK_URL` takes the English pack from
another folder address (the one that holds `pack-en.json`).

## Releasing

Before the first release with the English pack, run the offline-pack workflow once by hand
(Actions, Offline pack, Run workflow, or `gh workflow run offline-pack.yml`) and wait until the
`offline-pack` release holds `pack-en.json`: the release smoke test saves the English pages from
it. After that the workflow keeps the pack current by itself.

1. Set the new version in `package.json` (`npm version <x.y.z> --no-git-tag-version` also updates
   `package-lock.json`), commit, and push the commit to `main` (`git push`) so that CI checks it.
2. Push a tag that matches it: `git tag v<x.y.z>` and `git push origin v<x.y.z>`.
3. The [release workflow](../.github/workflows/release.yml) builds every package and checks it
   (see "How the releases are tested" in the README): it starts the Windows installer, zip and
   unpacked app, the app from each dmg, the deb on three Ubuntu versions and the AppImage; it
   installs the rpm on Fedora without starting it. Then it creates a **draft** release with the
   packages, `SHA256SUMS.txt` and the text of `.github/release-notes.md`.
4. Look at the screenshots in the workflow's `smoke-*` artifacts, then publish the draft.

Started by hand (Actions, Release, Run workflow), the workflow builds and tests without
publishing anything, whichever branch or tag it is started on. The
[CI workflow](../.github/workflows/ci.yml) builds, type-checks, runs the unit tests and checks the
syntax of the scripts on all three systems for every push to `main` and every pull request.

## How it is built

```
Electron main process (src/main)
├─ index.ts            start-up, single instance, files from the command line and from macOS
├─ main-window.ts      one window: a 44 px toolbar view above the site view
├─ site-session.ts     the site's session: request handler, permissions, screen capture
├─ cache/
│  ├─ store.ts         content-addressed file store with a staging area for updates
│  ├─ fetcher.ts       fetches site files, decides between saved copy and staging area
│  ├─ handler.ts       answers every https request of the site view (offline logic)
│  ├─ desktop-pages.ts rewords pages, page data and scripts on their way to the window
│  ├─ library.ts       downloads the pages of the saved languages and commits a finished update
│  └─ pack.ts          the English pack: its file format, writing and checked reading
├─ github-pack.ts      downloads the English pack from the offline-pack release
├─ actions.ts          decides what to download and from where (bringUpToDate)
├─ downloads.ts        saving exported files
├─ files.ts            handing files from disk to the page
├─ ipc.ts              the only channel between the shell interface and the main process
└─ menu.ts, context-menu.ts, panel-windows.ts, settings.ts, ...

Shell interface (src/renderer): React 19 with TanStack Router, Query, Table and Form
├─ routes/toolbar.tsx          the toolbar inside the main window
├─ routes/_panel/library.tsx   offline library with the disk map and the tool list
├─ routes/_panel/downloads.tsx, settings.tsx, about.tsx, contact.tsx, privacy.tsx
└─ routes/picker.tsx           screen and window chooser for recordings

Shared (src/shared): settings schema, the desktop wording rules, constants, and platform.ts,
which names each system, its file manager and its keyboard shortcuts.

Preloads (src/preload): shell.ts exposes the IPC bridge to the shell interface only;
site.ts reports the site's theme and never exposes anything to the site.

Pack maker (src/pack): make-pack.ts runs the app's own download code in plain Node and writes
the English pack; scripts/site-pack.mjs bundles and runs it.
```

The site view and the shell interface live in separate sessions. The site is third-party content:
it runs sandboxed with context isolation, has no access to the shell's IPC, cannot open windows or
navigate away from jellykit.site, not even through a server redirect (other links open in the
default browser, at most one per second and five per minute), and its permission requests go
through the rules below.

### Differences between the systems

| Area | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Menu | Hidden behind the toolbar's Menu button; F10 opens it | The menu bar at the top of the screen, with the app menu first; no Menu button | As on Windows |
| Shortcuts | `Ctrl`, `Alt` | `⌘`, `⌥`, written as symbols; the site's own key hints keep `⌘` | As on Windows |
| Closing the last window | Quits | The app keeps running, as Mac apps do; Quit is in the app menu | Quits |
| Files from the system | Command line | The `open-file` event (Finder, Dock, Open With) | Command line, as `file://` URLs from the desktop entry |
| System sound in recordings | Yes | No (Electron supports it on Windows only) | No |
| Screen recording permission | None needed | Screen & System Audio Recording in System Settings, then a restart | Wayland: the system's sharing dialog |
| Camera and microphone | The app's prompt | The app's prompt, then macOS's own | The app's prompt |
| Print hints in the tools | "Microsoft Print to PDF" | "Save as PDF" in the PDF menu | "Print to File" with PDF as the format |
| Global shortcut modifiers | `Ctrl`, `Alt`, `Shift`, `Super` | also `Command`, `Option` | As on Windows |

### How pages are served

| Kind of file | Online | Offline |
| --- | --- | --- |
| Hashed build files (`/_next/static/…`) | Saved copy if present, else fetched once and saved | Saved copy |
| Pages and route data | Network first (with a conditional request), saved copy if the network fails | Saved copy; a page that was never saved shows an explanation |
| Unhashed assets (pdf.js files, images) | Saved copy, refreshed in the background; network first while an update is pending | Saved copy |
| HEAD requests for the site's files | Saved copy if present, else passed through | Saved copy; 504 when not saved |
| Other hosts | Passed on with the browser's cross-origin rule applied by the app (see below) | Fail as they would in a browser |
| Requests to the site other than GET and HEAD | Passed through untouched | Fail as they would in a browser |

### The offline copy and its languages

The offline copy holds the languages the user saved. For each, it holds every page of the site
map in that language, plus pages that other pages link to but the site map leaves out, and
everything those pages need. English is at the root; a first folder of two lowercase letters
is another language, and so is one of three letters that names a language (`/bho/` Bhojpuri,
`/mai/` Maithili, but not the English category `/pdf/`); the app asks the system's language names
(`Intl.DisplayNames`) for that (`languageOfPath` and `isLanguageCode` in
`src/shared/site-pages.ts`; the end-to-end scripts use the same rule from
`tests/e2e/languages.mjs`). A language the site adds needs no change in the app, only a wording
list. In the site's build of 5 December 2026 (-jv6N1mNw6mjlLzW744-z) a copy with every language
held 12,348 pages and 98,360 files, about 304 MB on disk: 567 English pages and 561 in each of
21 more languages (`ar`, `bho`, `bn`, `de`, `es`, `fr`, `hi`, `id`, `ja`, `kn`, `ko`, `mai`,
`nl`, `pl`, `pt`, `ru`, `ta`, `te`, `ur`, `vi`, `zh`). The site went from seven to 11 more
languages on 4 December 2026 and to 21 on 5 December. The English part was 567 pages and 4,424
saved answers, about 20 MB on disk.

A copy saved before three-letter folders counted as languages keeps those pages, but did not list
their languages; when it is opened, the app adds the three-letter languages of its saved pages to
the list once (`threeLetterLanguages` in `src/main/cache/store.ts`).

What comes from where is decided in `bringUpToDate` (`src/main/actions.ts`):

| Situation | English pages | Other languages |
| --- | --- | --- |
| No English pages saved (first start) | The English pack from GitHub, never the site | A language asked for meanwhile follows from the site |
| The copy is of the site's current version and the user adds a language | Kept | The new language from the site |
| The site has a new version, and the pack on GitHub is of that version | From the new pack | The saved languages from the site, in the same run |
| The site has a new version, and the pack is not (yet) | The copy waits and the app looks again every hour | Wait too |
| As above, but the pack has not caught up for two days, or the user adds a language meanwhile | From the site | From the site |

A language is added when the user saves it in the Library window, or when the site view opens a
page in a language that is not saved while online: with automatic updates on, the app saves it;
with them off, it offers a button. The Library window can also remove a language (English stays).

The saved copy is always of one build of the site. A run that sees files of two builds (the site
was redeployed while it ran) tries once more and otherwise fails and leaves the saved copy as it
was. When the site is redeployed, the new version is downloaded into a staging area and replaces
the saved copy in one step, only after all of it has arrived. An interrupted update leaves the
saved copy as it was.

### The English pack

The English pack is one file with every English page and everything those pages need, as the app
would save them from the site: `pack-en-<build>.bin`, a gzip of a JSON header (build, entries,
offsets) and the answers' bodies, each body stored once (`src/main/cache/pack.ts`). Next to it,
`pack-en.json` names the file, its build, size and SHA-256 sum. The app reads `pack-en.json`
from `https://github.com/gopalinternship-unibasel/jellykit-desktop/releases/download/offline-pack/`,
downloads the pack, checks size, sum and build, checks every entry, and then runs the normal
library download with the pack as the source: an answer the pack holds is not asked of the site.

The workflow `.github/workflows/offline-pack.yml` keeps the pack current. Every 30 minutes it
compares the build the site runs with the pack's build. When they differ, it runs
`node scripts/site-pack.mjs --out pack` and replaces the pack on the `offline-pack` release. That
release is a pre-release and is never marked as the latest, so the download links to the app
keep pointing at the app. It keeps the newest two packs, since an app may still be downloading
the older one. In December 2026 the pack was 15.1 MB (156.9 MB of answers unpacked) and took
under a minute to make.

### Requests to other hosts

The app answers every request of the site view itself, so a request to another host leaves from
the app, not from the page, and the browser's cross-origin check would not run. The app applies
the rule instead (`src/main/cross-origin.ts`):

- A script of the page can read an answer from another host only if that host allows it (CORS).
  The HTTP-client tools therefore reach the same addresses as in a browser, and no others.
- Requests that change something (POST, PUT, DELETE) are sent once, with the page's origin, and
  fail when the host does not allow them.
- Cookies are never sent to other hosts.
- Pictures, style sheets, scripts, fonts, audio and video from other hosts still load.

Two differences from a browser remain. A picture, script or style sheet from another host can be
read by the page's own scripts, where a browser would only show or run it. And a page of another
host is shown in a frame only if that host allows cross-origin reads. The site embeds no such
frames.

### Permissions and downloads

- Camera, microphone and reading the clipboard (the tools' Paste buttons): ask, always allow or
  never allow, set in Settings. On a Mac an allowed request then also needs macOS's own
  permission; a refusal there is explained once per run with a button for System Settings.
- Screen recording always goes through the app's chooser of screens and windows (on Wayland, the
  system's dialog). Two calls of a page raise the same permission request: getDisplayMedia, which
  goes on to the chooser, and the old getUserMedia "desktop" source, which would hand over a
  screen without any chooser. They can only be told apart after the request is granted, so a
  page whose request did not reach the chooser is closed. On Windows the order of the two calls
  was measured and the page is closed at once, before the capture can deliver a frame. On macOS
  and Linux the order is not known until a getDisplayMedia request of the run has reached the
  chooser at once; until then (and for the whole run if the chooser came late) each request
  waits up to 500 ms for a late chooser, so an old "desktop" capture runs for up to 500 ms before
  the page is closed. Grants are counted against chooser calls, so one page cannot cover the
  other path with a second call (`lateChooserVerdict` in `site-session.ts`).
- A tool that wants to write into a folder or file the user picked asks once per folder or file
  and run. Location, notifications, USB and similar are refused.
- Exports of the tools are saved to the downloads folder (or where the user chooses); a file
  saved without the dialog never overwrites an existing one. A file from another address, a program or script (Windows
  programs, scripts, macOS apps and disk images, Linux packages and launchers, and similar), or a
  file after more than 20 automatic saves within 10 seconds always shows the save dialog. Open
  shows a program or script in its folder instead of running it.

### What is adapted for the desktop

The saved files of the tools are never rewritten. Parts that do not apply are hidden or replaced
in the page as it is shown (`src/shared/site-pages.ts`, `src/preload/site.ts`,
`src/main/main-window.ts`), and the texts are reworded on their way from the saved copy to the
window (`src/shared/desktop-wording.ts`, `src/main/cache/desktop-pages.ts`):

| Part of the site | In the desktop app |
| --- | --- |
| Donation link (sidebar, header, Settings page) and the notes asking for feedback through the site's own addresses | Hidden by a style sheet, in every language. |
| The home page's footer with the site owner's name, the notes that ask for feedback on X, and the owner's picture | Hidden in every language: the style sheet hides a paragraph, list item or small box that holds a link to a profile on X or Twitter, and the site's `x-avatar` picture. The site links there only to its owner, and no tool writes such a link (checked on every saved page and script in December 2026). The app's code names no person. |
| Donation pop-up that the site's code opens after a minute of use | Never opens: before the page's code runs, the app writes the entry into the session's storage that the site itself writes when the pop-up is closed. The style sheet hides it as well. `node tests/e2e/probe-popup.mjs` leaves the app open for longer than that minute and looks; with `--without-entry` it takes the app's entry away first. |
| The home page's badge with the number of people who use the website | Hidden: it is a figure about the website, not about this app. |
| Contact page, in every language (`/contact/`, `/de/contact/` ...) | Replaced by the app's Contact page: what to check first, how to report a problem, version and data folder. Problems go to this repository's issue tracker (`SUPPORT_CONTACT` and `ISSUES_URL` in `src/shared/constants.ts`). |
| Privacy page, in every language | Replaced by the app's Privacy page: what the network is used for, what is kept on this computer and where, permissions, how to remove data. |
| Settings page of the tools | Kept, in desktop wording, with a row that opens the app's own settings. The menu calls it Go, Tool Settings. |
| Website wording on every page ("Right in your browser", "stored in this browser", "Works offline after the first visit", "close other tabs", error messages that send the reader to Chrome or Safari, and so on) | Reworded for a desktop app ("Right on your desktop", "stored on this computer", "Works offline once the library is downloaded", "close other programs", "the app"), in English and in the site's 21 other languages. On Windows and Linux, keys drawn as keys ("⌘ K") are named Ctrl from the first moment; on a Mac the symbol stays. The English rules are built per system by `wordingRules(platform)` in `src/shared/desktop-wording.ts`; each other language has a list of phrases in `src/shared/wording/`. |
| Page titles ("Image Rotator \| Free, No Upload \| Jellykit", and what the site adds in its other languages) | The window title and the toolbar show the tool's name only. |
| Sponsors on the home page, the row that offers a sponsor slot with the site owner's profile, and links the site marks as sponsored | Hidden in every language, together with the column that held them. Since 5 December 2026 the site marks every sponsor link with `data-sponsor-link`: the style sheet hides the box that holds such a link and the column above it, and gives the headline the full width. The site's earlier layout put the sponsors in a box with a label in the page's language; those rules stay (one label for each of the 12 languages of 4 December 2026, and the box's shape for any other), so a copy saved from an older build looks the same. Checked in Electron on the home page of every language of the builds of 4 and 5 December 2026: no sponsor, picture or X link is visible, and the headline takes the full width. |
| Career category (its page holds no tool, only a sponsored listing) | Left out of the sidebar, the category row and the Browse sheet, in every language; asked for by address it is answered with the home page of that language. |

A link to a replaced page opens the app's page instead, whether it is clicked, asked for from the
menu, or reached by the site's own code. A replaced or removed page does not stay in the Back and
Forward history, and the app does not start on one.

#### How the wording is changed

A text of the site reaches the window in three ways: as markup in the page, as the page's data
(embedded in the page, and in separate `.txt` files that the site's code fetches when moving
from page to page), and as text inside a script. The site's code compares the three when it
takes over a page and puts back whatever differs, so one list of phrase rules is applied to all
three as they are handed to the window:

- The rules are whole phrases ("in your browser", "this browser's"), never the bare word. What is
  a tool's own subject stays: "Browser Mockup", "Archive Browser", "sent by browsers".
- In the page data a text row carries its length in bytes in front of it; a reworded row gets
  its new length. A page whose data cannot be read that way is handed on as the site delivered
  it, and the app writes its address to `errors.log` in the profile folder.
- Page data is tested row by row with one quick test before the rules run (`TRIGGER` for the
  English rules, and the trigger words of each language's list for its phrases), so every
  phrase a rule looks for must contain a trigger word of its own; otherwise the markup would
  change and the row would not, and the site's code would put its wording back (React error
  #418). The unit tests check this for every sample, every language and every system.
- A text that was reworded is not changed by a second pass, and no replacement brings in a
  character that markup, data or a script would have to escape (`"`, `\`, `'`, `<`, `>`, `&`,
  a backtick, `${` or a line break). The unit tests check both.
- The tools that print tell the user which printer to choose. The website names the browser's
  "Save as PDF"; the app names the one the system's print dialog offers (see the table of
  differences above).
- The engine keeps compiled code for the site's scripts in the profile. So that a build with
  other wording rules does not meet code compiled from another text, the app throws that code
  away at every start, before the first window opens (`src/main/code-cache.ts`).

When the site changes a text, the new text is shown as the site wrote it until a rule covers it;
nothing breaks. `node tests/e2e/probe-wording.mjs [route ...]` prints what a page shows, and the
all-pages check of `npm run e2e` fails on any page that still shows website wording.

The rules in `src/shared/desktop-wording.ts` are for English. Each of the site's other languages
has a list of plain phrases in `src/shared/wording/<code>.ts`, with the desktop words for each
(`src/shared/wording/types.ts` says how they are written; `{url}` stands for an address of the
site). The phrases of a language are joined into one pattern, longest first, and applied before
the English rules. Since December 2026 the site's scripts hold every text in all its languages,
as `{en:"...",zh:"...",...}`, so the scripts get every language's phrases. A headline split over
two elements (the home page's "Right in your / browser.") has a rule of its own for each form
the site has used, and each language gives its two pieces.

`node tests/e2e/check-wording.mjs <code>` checks one language against a saved copy that holds it
(`--profile`, by default `.e2e/all-langs/profile`): it applies the list to every page, data file
and script, and writes `.e2e/lang-work/<code>/report.md` with what each phrase changes, the
phrases that change nothing, a phrase changed in a page's markup but not where the page's code
takes the text from, the window titles, and every text that still holds a suspect word after
rewording (the words are in `tests/e2e/wording-suspects/<code>.txt`). With `--all-languages` it
loads every list at once, as the app does, and also shows a phrase of another language that
changes this language's texts. `node tests/e2e/wording-material.mjs <profile> .e2e/lang-input [<code>...]` writes, for
each language, its texts next to the English ones and the app's English wording: the material
for writing or updating a list. `tests/unit/language-wording.test.ts` holds every list to the
rules of `types.ts`.

After the site is rebuilt, the quickest check is to compare a saved copy of the old build with
one of the new: run every rule over the English pages, data files and scripts of both, and list
the rules that matched the old copy but not the new one, and the website wording that is left
after rewording in the new copy only. The release smoke test watches the home page for a few
seconds after it loads, because the site's code puts back any text its own data disagrees with
(React error #418) about a second after the page has appeared.

### The packaged app

The packages switch off the Electron features an app of this kind does not need
(`electronFuses` in `package.json`): running the program as plain Node.js, the `NODE_OPTIONS`
variable, and loading code from anywhere but the application archive. The archive's hash is
checked on Windows and macOS; Electron has no such check on Linux.
Starting it with `--inspect` stays possible, because the end-to-end checks drive the packaged app
that way.

## Where data lives

Everything is in one folder: `%APPDATA%\Jellykit Desktop` on Windows,
`~/Library/Application Support/Jellykit Desktop` on macOS, `~/.config/Jellykit Desktop` on Linux
(`$XDG_CONFIG_HOME/Jellykit Desktop` when that variable is set).
It holds the offline library (`offline-library/`), the app's settings, the download history, the
window position, and the site's own storage (favorites, recent files, saved projects). Faults of
the main process are appended to `errors.log` there. Removing the app does not delete this
folder.

## Limits

- The app depends on the structure of the site (a static Next.js export). If the site changes
  how it is built, the offline download may need to be adapted; the end-to-end checks show that.
- The wording of the site's other languages was written for the site's versions of 4 December
  2026 (11 languages) and 5 December 2026 (the 10 languages added that day). A text the site changes later shows as the site wrote it until its list is updated;
  `tests/e2e/check-wording.mjs` shows which phrases no longer change anything.
- The English pages of a new site version wait for the offline-pack workflow, usually less than
  an hour. GitHub delays scheduled runs at busy times, and in a public repository it switches
  scheduled workflows off after 60 days without repository activity
  ([GitHub's docs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows),
  read 4 December 2026). Then the pack falls behind, and after two days the apps take updates
  from the site again. Turn the workflow back on under Actions when that happens.
- The site is redeployed often. An end-to-end run that starts during a deployment can fail at
  the first tool page; run it again before debugging.
- Not covered by automated checks: dragging the title bar, the right-click menu, the question
  before a tool writes into a folder, and printing into a file through the print dialog.
- macOS and Linux are covered by the release workflow's start-up runs only, and the rpm is
  installed there but not started. Not yet tried on a real Mac or Linux desktop: macOS's screen, camera and microphone permission prompts, recording
  without system sound, the Wayland sharing dialog, full screen on a Mac, and whether an
  ad-hoc-signed update keeps the macOS permissions or asks for them again.
- Files handed over by a second launch while the "Leave this tool?" question is open are not
  opened if the user then chooses Leave.
- The packages are not code-signed (Windows) or notarized (macOS), so both systems warn on the
  first start. The README explains what to do.
