#!/bin/bash

# The .rpm's after-remove script, set in package.json as build.rpm.afterRemove. It is
# electron-builder's own after-remove.tpl (app-builder-lib/templates/linux/after-remove.tpl,
# electron-builder 26.18.0) with one addition in front, and electron-builder fills in the same
# values as in its own template (the program's name and its folder under /opt). The .deb keeps
# the stock script, because dpkg runs the old package's after-remove script before the new
# package's after-install script, so the new one sets up the link again.
#
# rpm runs this script with the number of versions of the package that stay installed as $1:
# 0 when the package is removed, 1 or more when it is replaced by an upgrade or a reinstall. In
# the second case rpm runs it after the new version's after-install script, and the stock part
# below would delete the link /usr/bin/${executable} and the AppArmor profile that script has
# just set up. So it ends here when a version stays installed.
if [ "${1:-0}" -ge 1 ] 2>/dev/null; then
    exit 0
fi

# Delete the link to the binary
# update-alternatives --remove <name> <path>: 'path' must be the registered alternative binary,
# not the generic symlink — see https://man7.org/linux/man-pages/man1/update-alternatives.1.html
if type update-alternatives >/dev/null 2>&1; then
    update-alternatives --remove '${executable}' '/opt/${sanitizedProductName}/${executable}'
else
    rm -f '/usr/bin/${executable}'
fi

APPARMOR_PROFILE_DEST='/etc/apparmor.d/${executable}'

# Remove and unload apparmor profile.
if [ -f "$APPARMOR_PROFILE_DEST" ]; then
  # Unload the profile from the running kernel before deleting the file so the
  # policy is not left enforced until the next reboot.  Mirror the chroot guard
  # used in the after-install script — live AppArmor operations are not
  # meaningful inside a chroot.
  # https://wiki.debian.org/AppArmor/HowToUse
  if apparmor_status --enabled > /dev/null 2>&1; then
    if ! { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
      apparmor_parser --remove "$APPARMOR_PROFILE_DEST" || true
    fi
  fi
  rm -f "$APPARMOR_PROFILE_DEST"
fi
