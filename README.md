# Jellykit Desktop

An unofficial desktop app for the free tools of [jellykit.site](https://jellykit.site/), for
Windows, macOS and Linux. It opens the tools in a window of their own and keeps a complete copy of
them on your computer, so the tools also work without an internet connection.

This app is not made by, or affiliated with, the owner of jellykit.site. The tools are the
site's work. This repository holds only the desktop app around them: the tools' code is not part
of it or of the installers, and the app downloads it from jellykit.site, as a browser does.

## Download

Download the file for your system from the
[latest release](https://github.com/gopalinternship-unibasel/jellykit-desktop/releases/latest).

| System | File to download |
| --- | --- |
| Windows 10 or 11, 64-bit | `jellykit-desktop-<version>-win-x64.exe` (installer), or `jellykit-desktop-<version>-win-x64.zip` to use it without installing |
| macOS 13 Ventura or later, Apple silicon (M1 and later) | `jellykit-desktop-<version>-mac-arm64.dmg` |
| macOS 13 Ventura or later, Intel | `jellykit-desktop-<version>-mac-x64.dmg` |
| Ubuntu, Debian, Linux Mint and other Debian-based systems | `jellykit-desktop-<version>-linux-amd64.deb` |
| Fedora and other RPM-based systems that use dnf | `jellykit-desktop-<version>-linux-x86_64.rpm` |
| Any other Linux | `jellykit-desktop-<version>-linux-x86_64.AppImage` |

`<version>` stands for the version number in the file name, for example `1.4.0`. The Linux
packages are for 64-bit Intel and AMD processors (x86_64) only; there is no version for ARM
processors such as the Raspberry Pi's.

Which Mac do you have? Open the Apple menu and choose About This Mac. "Chip: Apple M1" (M2, M3
and so on) means Apple silicon; "Processor: ... Intel" means Intel.

Each release also has `SHA256SUMS.txt` with a checksum for every file. To compare one, run
`Get-FileHash <file>` in PowerShell on Windows, `shasum -a 256 <file>` on macOS or
`sha256sum <file>` on Linux, in the folder where you saved the file. Upper or lower case does not
matter when you compare.

## Install and start

### Windows

1. Run `jellykit-desktop-<version>-win-x64.exe`.
2. The app is not code-signed, so Windows may show "Windows protected your PC". Choose
   **More info**, then **Run anyway**.
3. The installer asks whether to install the app only for you (preselected, no administrator
   rights needed) or for everyone who uses the computer (needs administrator rights), and lets you
   choose the folder. The app then appears in the Start menu and on the desktop.

Without installing: unzip `jellykit-desktop-<version>-win-x64.zip` into a new, empty folder and
start `Jellykit Desktop.exe` in it. Windows may show the same warning for it.

If Smart App Control is turned on (Windows Security, App & browser control), Windows blocks apps
that are not code-signed, such as this one, and offers no **Run anyway**. The app can then only
be used with Smart App Control turned off.

### macOS

1. Open the `.dmg` file and drag **Jellykit Desktop** into **Applications**.
2. Open the app from Applications. It is not notarized by Apple, so the first time macOS does not
   open it and says that it cannot check the app. Close that message (for example with **Done**),
   but do not choose **Move to Trash**.
3. Open **System Settings**, then **Privacy & Security**. Scroll down to the line about
   Jellykit Desktop and choose **Open Anyway**, then confirm with your password. The button is
   there for about an hour after step 2. This is needed once for each version you download.

If macOS says instead that the app "is damaged and can't be opened", remove the download mark in
Terminal, then open the app again:

```sh
xattr -dr com.apple.quarantine "/Applications/Jellykit Desktop.app"
```

### Linux

Run the commands in the folder where you saved the file (for example after `cd ~/Downloads`).

Debian, Ubuntu, Linux Mint:

```sh
sudo apt install ./jellykit-desktop-<version>-linux-amd64.deb
```

Fedora (tested), and other RPM-based systems that use dnf:

```sh
sudo dnf install ./jellykit-desktop-<version>-linux-x86_64.rpm
```

Both install the app into `/opt/Jellykit Desktop` and add **Jellykit Desktop** to the
applications menu. You can also start it with `jellykit-desktop` in a terminal. When the file is
in your home folder, `apt` may print a note that the download "is performed unsandboxed as root";
it does no harm.

AppImage, on any distribution:

```sh
chmod +x jellykit-desktop-<version>-linux-x86_64.AppImage
./jellykit-desktop-<version>-linux-x86_64.AppImage
```

If the AppImage does not start because FUSE is missing, start it with
`--appimage-extract-and-run` at the end of that command.

## Online and offline

- **The first start needs an internet connection.** The app opens the tools from jellykit.site
  and saves a complete copy of the whole site on your computer in the background: in December
  2026 about 4,500 pages in the site's eight languages. The Library window counts a little over 100 MB
  of saved files; on the disk they take up about 170 MB. In testing the first download took four to
  six minutes. The toolbar shows how far it has got, and **Library > Offline Library…** shows the
  details.
- **After that, the tools work offline.** Without a connection the app answers every page from
  the saved copy. **Library > Work Offline** does the same while you are online.
- **While online, the copy is kept up to date.** When the site publishes a new version, the app
  downloads it and swaps it in only once all of it has arrived.
- The tools work on your files on your computer. Only the HTTP client tools need the internet by
  their nature: they contact the addresses you type.

## What the app adds

- Its own menus and keyboard shortcuts, written the way your system writes them (`Ctrl` on
  Windows and Linux, `⌘` on a Mac). On Windows and Linux the menus open from the **Menu** button
  (three lines) at the left of the toolbar, or with F10; on a Mac they are in the menu bar.
- **Open File…** in the File menu hands a file to the tool on screen. Opening a file with the app
  from your file manager (on Windows through **Open with**) shows the tools that can work on it.
- A downloads folder and a **Downloads** list. A file saved without asking never overwrites an
  existing one, and programs and scripts always ask where to save and are never run from the app.
- Permission prompts for the camera, the microphone and the clipboard, with **Ask each time**,
  **Always allow** and **Never allow** in Settings (**Library > Settings…**; on a Mac,
  **Jellykit Desktop > Settings…**).
- A chooser of screens and windows for screen recording. The system's sound can be recorded
  along with it on Windows only. On a Mac, recording needs the permission under
  **System Settings > Privacy & Security > Screen & System Audio Recording** (called
  **Screen Recording** in macOS 13 and 14), and the app must be restarted after you allow it.
  On Linux with Wayland, the system's own sharing dialog takes the place of the app's chooser.
- No account, no uploads and no tracking of its own. The site's page-view counter can be
  switched off in Settings.

## Your data

Settings, the offline copy, the download list and the tools' own saved data (favorites, recent
files, saved projects) are kept in one folder:

| System | Folder |
| --- | --- |
| Windows | `%APPDATA%\Jellykit Desktop` |
| macOS | `~/Library/Application Support/Jellykit Desktop` (in Finder: Go > Go to Folder) |
| Linux | `~/.config/Jellykit Desktop` (or `$XDG_CONFIG_HOME/Jellykit Desktop` if that is set) |

Removing the app does not delete this folder. Delete it yourself to remove your data. macOS also
keeps the permissions you gave the app under **System Settings > Privacy & Security**.

## Update

The app does not update itself. To update, download the new version from the
[releases page](https://github.com/gopalinternship-unibasel/jellykit-desktop/releases) and install
it over the old one, as above. For the zip or the AppImage, replace the old folder or file with
the new one; on a Mac, replace the app in Applications. Your settings and the offline copy are
kept. On a Mac, the first start of each new version needs step 3 of the installation again, and
macOS may ask again for permissions you gave earlier.

**Help > About Jellykit Desktop** shows the version you have (on a Mac,
**Jellykit Desktop > About Jellykit Desktop**).

## Uninstall

- **Windows:** in Settings, open Apps, then Installed apps (Apps & features on Windows 10), and
  uninstall Jellykit Desktop. For the zip, delete its folder.
- **macOS:** move Jellykit Desktop from Applications to the Trash.
- **Linux:** `sudo apt remove jellykit-desktop` or `sudo dnf remove jellykit-desktop`; for the
  AppImage, delete the file.

Then delete the data folder above if you want to remove your data too.

## How the releases are tested

Every release is built by GitHub Actions on Windows, macOS (Apple silicon and Intel) and Linux
([release workflow](.github/workflows/release.yml)). Before the files are attached to a release,
they are checked on machines of their system, each start with a fresh profile:

- Windows: the installer (installed silently), the zip and the unpacked app are started;
- macOS: the app is copied out of each `.dmg`, its signature is checked, and it is started;
- Linux: the `.deb` is installed and started on Ubuntu 22.04, 24.04 and 26.04 with Chromium's
  sandbox on, and the AppImage is started; the `.rpm` is installed on Fedora, where the app's
  libraries, a reinstall and the removal are checked, but it is not started.

On each system one of them also downloads the whole offline copy and is started again with the
network cut, and saved tool pages must then open.

Before this release, the Windows build also passed the longer end-to-end checks on a Windows 11
PC (`npm run e2e`): menus, files, downloads, permissions and screen recording; every page of the
saved copy that the app shows, opened offline in desktop wording; and an update of the saved
copy. These longer checks have not been run on macOS or Linux, and the app has not yet been used
by hand there.

## Known limits

- The app changes the site's English texts that are written for a browser ("Right in your
  browser", "close other tabs") into words for a desktop app. Since December 2026 the site also
  offers Chinese, Japanese, Spanish, French, German, Hindi and Arabic. In those languages every
  tool works the same, offline too, but some texts still speak of a browser.
- The app shows the live site, so it changes when the site changes. When the site rewrites a
  text, the new text appears as the site wrote it until a new version of the app covers it.
- Windows and macOS warn on the first start because the app is not code-signed or notarized
  (see [Install and start](#install-and-start)).

## Problems and requests

Open an [issue](https://github.com/gopalinternship-unibasel/jellykit-desktop/issues). Issues are
public, so leave out private files and personal details. A problem that also happens on
jellykit.site in a browser belongs to the site, not to this app.

## For developers

How to build, test and release the app, and how it works inside:
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Licence

The code in this repository is under the [MIT licence](LICENSE). It covers this repository only.
The tools that the app shows, their code, texts and images, and the Jellykit name belong to the
owner of jellykit.site; they are not part of this repository or of the installers, and the
licence grants no rights to them.

The installers also contain open-source software under its own licences: Electron (with
Chromium), which brings its own licence files, and packages such as React and TanStack, whose
licence texts are in `THIRD_PARTY_NOTICES.txt` in the app's `resources` folder.
