# Jellykit Desktop

A desktop app for the free tools of [jellykit.site](https://jellykit.site/), for **Windows**, **macOS**, and **Linux**.

Run every tool in its own dedicated window, with a local copy kept on your computer so the tools also work without an internet connection.

> **Credits:** All of the tools are the work of [jellykit.site](https://jellykit.site/) and **Abhinav**, the creator of the site. This repository holds only the desktop app around them—the tools' code is not part of this repository's code or its installers. The app downloads it at runtime: the English pages as one file from this repository's [offline-pack](https://github.com/gopalinternship-unibasel/jellykit-desktop/releases/tag/offline-pack) release, a copy of the site that is renewed when the site changes, and everything else directly from `jellykit.site`, just like a browser.

[Download](#download) · [Install](#install-and-start) · [Offline Mode](#how-offline-mode-works) · [Features](#features) · [Your Data](#your-data) · [Update](#update) · [Uninstall](#uninstall) · [Help](#problems-and-requests)

## Why use Jellykit Desktop?

- **Works offline** — On first launch, the app downloads the English pages from GitHub. After that, every tool works without an internet connection. Other languages can be added when you need them.
- **Native desktop workflow** — Dedicated window, OS-native menus and shortcuts, direct **Open with** support from your file manager, and a built-in downloads manager.
- **Private and local** — Your files stay on your computer, with no account, no uploads, and permission prompts for camera, microphone, and clipboard access.
- **Cross-platform** — Ready-to-use packages for Windows, macOS (Apple silicon & Intel), and 64-bit Linux.

## Download

Get the file for your system from the [**Latest Release**](https://github.com/gopalinternship-unibasel/jellykit-desktop/releases/latest) page:

| Operating system | File to download | Notes |
| --- | --- | --- |
| **Windows 10 / 11** (64-bit) | `jellykit-desktop-<version>-win-x64.exe` | Standard installer (recommended) |
| **Windows 10 / 11** (portable) | `jellykit-desktop-<version>-win-x64.zip` | Unzip and run—no install needed |
| **macOS 13 Ventura+** (Apple silicon: M1, M2, M3…) | `jellykit-desktop-<version>-mac-arm64.dmg` | For Apple silicon Macs |
| **macOS 13 Ventura+** (Intel) | `jellykit-desktop-<version>-mac-x64.dmg` | For Intel-based Macs |
| **Ubuntu, Debian, Linux Mint** | `jellykit-desktop-<version>-linux-amd64.deb` | Debian-based distros (`apt`) |
| **Fedora** & other `dnf` distros | `jellykit-desktop-<version>-linux-x86_64.rpm` | RPM-based distros (`dnf`) |
| **Any other Linux** | `jellykit-desktop-<version>-linux-x86_64.AppImage` | Portable, works on any distro |

- Replace `<version>` with the release version number (for example, `1.5.1`).
- Linux packages are for **64-bit x86_64** (Intel/AMD) only; there is no ARM build (such as for Raspberry Pi).

<details>
<summary>Not sure which Mac you have?</summary>

Open the **Apple menu ()** in the top-left corner and choose **About This Mac**:

- **Chip: Apple M1** (or M2, M3, M4…) → download the **Apple silicon** (`arm64`) `.dmg`.
- **Processor: … Intel** → download the **Intel** (`x64`) `.dmg`.

</details>

<details>
<summary>Verify your download with SHA-256 checksums (optional)</summary>

Every release includes a `SHA256SUMS.txt` file with a checksum for each download. In the folder where you saved the file, run:

- **Windows (PowerShell):** `Get-FileHash <file>`
- **macOS:** `shasum -a 256 <file>`
- **Linux:** `sha256sum <file>`

Compare the result against `SHA256SUMS.txt` (upper or lower case does not matter).

</details>

## Install and start

Jump to your system: [Windows](#windows) · [macOS](#macos) · [Linux](#linux)

### Windows

#### Installer (`.exe`)

1. Run `jellykit-desktop-<version>-win-x64.exe`.
2. Because the app is not code-signed, Windows may show **"Windows protected your PC"**. Click **More info**, then **Run anyway**.
3. Follow the installer prompts:
   - Choose **Only for me** (preselected, no administrator rights needed) or **Anyone who uses this computer** (needs administrator rights).
   - Optionally choose a different installation folder.
4. Launch **Jellykit Desktop** from the Start menu or the desktop shortcut.

#### Portable (`.zip`, without installing)

1. Unzip `jellykit-desktop-<version>-win-x64.zip` into a **new, empty folder**.
2. Start `Jellykit Desktop.exe` inside that folder (Windows may show the same warning on first launch).

> [!NOTE]
> **Smart App Control:** If **Smart App Control** (*Windows Security → App & browser control*) is turned on, Windows blocks unsigned apps without offering **Run anyway**. The app can only be used with Smart App Control turned off.

### macOS

1. Open the `.dmg` file and drag **Jellykit Desktop** into **Applications**.
2. Open **Jellykit Desktop** from **Applications**. Because the app is not notarized by Apple, macOS will block the first launch and say it cannot check the app. Close that message (for example, click **Done**)—do **not** choose **Move to Trash**.
3. Open **System Settings → Privacy & Security**, scroll down to the line about **Jellykit Desktop**, click **Open Anyway**, and confirm with your password.
   - This button stays available for about an hour after step 2 and is needed once for each version you download.

<details>
<summary>macOS says the app "is damaged and can't be opened"?</summary>

Remove the download quarantine mark in **Terminal**, then open the app again:

```sh
xattr -dr com.apple.quarantine "/Applications/Jellykit Desktop.app"
```

</details>

### Linux

Run the commands below in the folder where you saved the file (for example, after `cd ~/Downloads`).

#### Debian, Ubuntu, Linux Mint (`.deb`)

```sh
sudo apt install ./jellykit-desktop-<version>-linux-amd64.deb
```

#### Fedora and other `dnf`-based systems (`.rpm`)

```sh
sudo dnf install ./jellykit-desktop-<version>-linux-x86_64.rpm
```

Both packages install into `/opt/Jellykit Desktop`, add **Jellykit Desktop** to your applications menu, and let you launch it from a terminal with `jellykit-desktop`.

> [!NOTE]
> When installing a `.deb` from your home folder, `apt` may note that the download *"is performed unsandboxed as root"*. This is harmless.

#### Any Linux distribution (`AppImage`)

```sh
chmod +x jellykit-desktop-<version>-linux-x86_64.AppImage
./jellykit-desktop-<version>-linux-x86_64.AppImage
```

<details>
<summary>AppImage won't start because FUSE is missing?</summary>

Start it with `--appimage-extract-and-run`:

```sh
./jellykit-desktop-<version>-linux-x86_64.AppImage --appimage-extract-and-run
```

</details>

## How offline mode works

1. **First launch needs an internet connection** — The app downloads the English pages in the background. They come from this repository on GitHub (the [offline-pack](https://github.com/gopalinternship-unibasel/jellykit-desktop/releases/tag/offline-pack) release), not from `jellykit.site`. As of December 2026 that is one file of about 15 MB with all 567 English pages. It takes under 30 MB on disk and was saved in about 10 seconds in testing. Watch progress in the toolbar or open **Library → Offline Library…** for details.
2. **Other languages when you want them** — The site also comes in 21 other languages: Arabic, Bengali, Bhojpuri, Chinese, Dutch, French, German, Hindi, Indonesian, Japanese, Kannada, Korean, Maithili, Polish, Portuguese, Russian, Spanish, Tamil, Telugu, Urdu, and Vietnamese. To save one, open **Library → Offline Library…** and choose **Save** next to it. If you open a page in another language while online, the app saves that language too (or shows a **Save** button, if automatic updates are off). Other languages come directly from `jellykit.site`, about 560 pages each.
3. **Works offline afterward** — Without an internet connection, every saved page opens from your computer. A page in a language you have not saved tells you so. You can also switch to offline mode while connected via **Library → Work Offline**.
4. **Stays up to date automatically** — When `jellykit.site` publishes a new version, the app updates the saved copy in the background and switches over only once the entire update has arrived. The English pages again come from GitHub, usually within an hour of the change. If GitHub has no new copy after two days, the app takes the update from the site.

> [!TIP]
> **Local processing:** The tools work directly on files on your computer. Only the HTTP client tools require internet access, since they contact the addresses you type.

## Features

- **Native menus & shortcuts** — Written using your system's conventions (`Ctrl` on Windows and Linux, `⌘` on macOS). On Windows and Linux, open menus from the **Menu** button (three lines, top-left of the toolbar) or press `F10`; on macOS, use the menu bar.
- **Direct file opening** — Use **File → Open File…** to hand a file to the current tool, or open a file from your file manager (via **Open with** on Windows) to see tools that can work on it.
- **Safe downloads manager** — Includes a dedicated downloads folder and **Downloads** list. Automatic saves never overwrite existing files, and programs or scripts always ask where to save and are never executed from inside the app.
- **Permission controls** — Prompts for camera, microphone, and clipboard access with **Ask each time**, **Always allow**, and **Never allow** options in Settings (**Library → Settings…** on Windows/Linux; **Jellykit Desktop → Settings…** on macOS).
- **Screen recording chooser** — Pick which screen or window to record:
  - **Windows:** Can also capture system audio alongside video.
  - **macOS:** Needs permission under **System Settings → Privacy & Security → Screen & System Audio Recording** (*Screen Recording* on macOS 13 and 14), followed by restarting the app.
  - **Linux (Wayland):** Uses the system's own sharing dialog in place of the app's chooser.
- **Private by default** — No account, no uploads, and no tracking of its own. The site's page-view counter can be switched off in Settings.

## Your data

Settings, the offline copy, the downloads list, and the tools' saved data (favorites, recent files, saved projects) are stored in one folder:

| Operating system | Data folder |
| --- | --- |
| **Windows** | `%APPDATA%\Jellykit Desktop` |
| **macOS** | `~/Library/Application Support/Jellykit Desktop` *(Finder: Go → Go to Folder)* |
| **Linux** | `~/.config/Jellykit Desktop` *(or `$XDG_CONFIG_HOME/Jellykit Desktop` if set)* |

> [!NOTE]
> Uninstalling the app does **not** delete this folder—delete it manually if you want to remove your data. On macOS, permissions you granted also remain under **System Settings → Privacy & Security**.

## Update

The app does not update itself automatically. To update:

1. Check your installed version under **Help → About Jellykit Desktop** (on macOS: **Jellykit Desktop → About Jellykit Desktop**).
2. Download the new version from the [Releases page](https://github.com/gopalinternship-unibasel/jellykit-desktop/releases).
3. Install it over the old version (for the `.zip`, replace the old folder; for the `AppImage`, replace the file; on macOS, replace the app in **Applications**).

Your settings and offline copy are kept. On macOS, repeat step 3 of the installation (**Open Anyway**) for each new version; macOS may also ask again for previously granted permissions.

## Uninstall

- **Windows:** Open **Settings → Apps → Installed apps** (*Apps & features* on Windows 10) and uninstall **Jellykit Desktop**. For the `.zip`, delete its folder.
- **macOS:** Move **Jellykit Desktop** from **Applications** to the **Trash**.
- **Linux:** Run `sudo apt remove jellykit-desktop` or `sudo dnf remove jellykit-desktop`; for the `AppImage`, delete the file.

Delete the [data folder](#your-data) above if you also want to remove your saved settings and offline copy.

## How the releases are tested

Every release is built and checked by GitHub Actions ([release workflow](.github/workflows/release.yml)) using fresh profiles on each system:

| Platform | Automated checks before release |
| --- | --- |
| **Windows** | Silent installer, `.zip`, and unpacked app launched; English pages saved from GitHub & network-cut verification. |
| **macOS** | App extracted from each `.dmg` (`arm64` and `x64`), signature verified, and launched; English pages saved from GitHub & network-cut verification. |
| **Linux** | `.deb` installed and launched on Ubuntu 22.04, 24.04, and 26.04 with Chromium's sandbox enabled; `AppImage` launched; English pages saved from GitHub & network-cut verification. `.rpm` installed on Fedora with libraries, reinstall, and removal checked (not launched). |

Before release, the Windows build also passes the longer end-to-end suite on a Windows 11 PC (`npm run e2e`): menus, file opening, downloads, permissions, screen recording, opening every saved page offline in desktop wording, and updating the saved copy. *(These extended checks and manual testing have not yet been run on macOS or Linux.)*

## Problems and requests

Open an [issue on GitHub](https://github.com/gopalinternship-unibasel/jellykit-desktop/issues).

- Issues are public—please leave out private files and personal details.
- A problem that also happens on `jellykit.site` in a browser belongs to the site, not to this desktop app.

## For developers

Instructions for building, testing, and releasing the app—and an overview of how it works inside—are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Credits

All of the tools in this app come from [jellykit.site](https://jellykit.site/). Full credit for the site and its tools goes to **Abhinav**, the creator of `jellykit.site`.

## Licence

The code in this repository is under the [MIT licence](LICENSE). It covers this repository only.

The tools that the app shows—their code, texts, and images—and the Jellykit name belong to **Abhinav**, the creator of [jellykit.site](https://jellykit.site/); they are not part of this repository's code or of the installers, and the licence grants no rights to them. It grants none to the copy of the English pages on the offline-pack release either.

The installers also contain open-source software under its own licences: Electron (with Chromium), which brings its own licence files, and packages such as React and TanStack, whose licence texts are in `THIRD_PARTY_NOTICES.txt` in the app's `resources` folder.
