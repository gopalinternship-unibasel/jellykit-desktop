An unofficial desktop app for the free tools of [jellykit.site](https://jellykit.site/). It is not made by, or affiliated with, the site's owner.

## Which file to download

| System | File |
| --- | --- |
| Windows 10 or 11 | `…-win-x64.exe` (installer), or `…-win-x64.zip` (no installation: unzip into a new, empty folder and start `Jellykit Desktop.exe`) |
| macOS 13 or later, Apple silicon (M1 and later) | `…-mac-arm64.dmg` |
| macOS 13 or later, Intel | `…-mac-x64.dmg` |
| Ubuntu, Debian, Linux Mint | `…-linux-amd64.deb` |
| Fedora and other RPM-based systems that use dnf | `…-linux-x86_64.rpm` |
| Any other Linux | `…-linux-x86_64.AppImage` |

The Linux files are for 64-bit Intel and AMD processors (x86_64) only. `SHA256SUMS.txt` lists a checksum for every file.

## First start

- The app is not code-signed (Windows) or notarized (macOS).
  - **Windows** shows "Windows protected your PC": choose **More info**, then **Run anyway**. With Smart App Control turned on, Windows blocks the app without that choice.
  - **macOS**: open the app once and close the message that macOS cannot check it (for example with **Done**), without choosing **Move to Trash**. Then open **System Settings**, **Privacy & Security**, scroll down and choose **Open Anyway**, and confirm. If macOS calls the app damaged, see the README.
- The first start needs an internet connection: the app then saves a complete copy of the site on the computer (in December 2026 about 4,500 pages in eight languages, about 170 MB of disk space; the download took four to six minutes in testing). After that the tools also work offline; only the HTTP client tools need the internet by their nature, because they contact the addresses you type.
- The app rewords the site's English pages for a desktop app. In the site's other languages some texts still speak of a browser.
- The app does not update itself: to update, download the new version from the releases page and install it over the old one. Removing the app keeps its data folder (settings and the offline copy); the README says where it is.

Step-by-step instructions for each system are in the [README](https://github.com/gopalinternship-unibasel/jellykit-desktop#readme).
