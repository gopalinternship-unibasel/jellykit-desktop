import { describe, expect, it } from 'vitest';
import {
  defaultDownloadsText,
  downloadToolName,
  fileSourceName,
  homeSymbol,
  homeSymbolNote,
  shortcutHelp,
  shortenHome,
  showInFolderAria,
  systemLabel,
  zoomHint,
} from '../../src/renderer/lib/format';
import { keyLabel, osName, shortcutLabel, showInFolderLabel, withShortcut } from '../../src/shared/platform';

describe('shortenHome', () => {
  it('writes the Windows home directory as %USERPROFILE%, which File Explorer expands', () => {
    expect(homeSymbol('win32')).toBe('%USERPROFILE%');
    expect(shortenHome('C:\\Users\\jane\\AppData\\Roaming\\Jellykit Desktop', 'win32')).toBe('%USERPROFILE%\\AppData\\Roaming\\Jellykit Desktop');
    expect(shortenHome('c:/users/Jane Doe/AppData/Roaming/Jellykit Desktop', 'win32')).toBe('%USERPROFILE%/AppData/Roaming/Jellykit Desktop');
    expect(shortenHome('C:\\Users\\jane', 'win32')).toBe('%USERPROFILE%');
  });

  it('writes the macOS and Linux home directories as ~', () => {
    expect(homeSymbol('darwin')).toBe('~');
    expect(homeSymbol('linux')).toBe('~');
    expect(shortenHome('/Users/jane/Library/Application Support/Jellykit Desktop', 'darwin')).toBe('~/Library/Application Support/Jellykit Desktop');
    expect(shortenHome('/home/jane/.config/Jellykit Desktop', 'linux')).toBe('~/.config/Jellykit Desktop');
    expect(shortenHome('/var/home/jane/.config/Jellykit Desktop', 'linux')).toBe('~/.config/Jellykit Desktop');
    expect(shortenHome('/root/.config/Jellykit Desktop', 'linux')).toBe('~/.config/Jellykit Desktop');
    expect(shortenHome('/home/jane', 'linux')).toBe('~');
  });

  it('leaves other paths alone', () => {
    for (const platform of ['win32', 'darwin', 'linux']) {
      expect(shortenHome('D:\\Data\\Jellykit Desktop', platform)).toBe('D:\\Data\\Jellykit Desktop');
      expect(shortenHome('/opt/jellykit', platform)).toBe('/opt/jellykit');
      expect(shortenHome('/homework/jane', platform)).toBe('/homework/jane');
      expect(shortenHome('/srv/home/jane', platform)).toBe('/srv/home/jane');
      expect(shortenHome('', platform)).toBe('');
    }
  });

  it('only shortens the start of the path', () => {
    expect(shortenHome('/data/Users/jane/x', 'darwin')).toBe('/data/Users/jane/x');
  });
});

describe('the Contact page note on the shortened data folder', () => {
  it('names the symbol that the path shows', () => {
    expect(homeSymbolNote('win32')).toBe('In the data folder, %USERPROFILE% stands for your user folder, so that your user name is not in the text.');
    expect(homeSymbolNote('darwin')).toBe('In the data folder, ~ stands for your home folder, so that your user name is not in the text.');
    expect(homeSymbolNote('linux')).toBe(homeSymbolNote('darwin'));
    for (const platform of ['win32', 'darwin', 'linux']) {
      expect(homeSymbolNote(platform)).toContain(` ${homeSymbol(platform)} stands for `);
    }
  });
});

describe('systemLabel', () => {
  it('shows on Windows the text of the main process, as before', () => {
    expect(systemLabel('win32', 'win32 x64')).toBe('win32 x64');
    expect(systemLabel('win32', 'win32 arm64')).toBe('win32 arm64');
  });

  it('writes the system name and the architecture on macOS and Linux', () => {
    expect(systemLabel('darwin', 'darwin arm64')).toBe('macOS (arm64)');
    expect(systemLabel('darwin', 'darwin x64')).toBe('macOS (x64)');
    expect(systemLabel('linux', 'linux x64')).toBe('Linux (x64)');
  });

  it('shows only the name when the architecture is missing', () => {
    expect(systemLabel('linux', '')).toBe('Linux');
    expect(systemLabel('darwin', 'darwin')).toBe('macOS');
  });
});

describe('texts that differ by system', () => {
  it('keeps the Windows wording as it was', () => {
    expect(fileSourceName('win32')).toBe('Windows');
    expect(defaultDownloadsText('win32')).toBe('Your Windows Downloads folder');
    expect(`Same as ${osName('win32')}`).toBe('Same as Windows');
    expect(zoomHint(100, 'win32')).toBe('100%. Change it with Ctrl and plus or minus.');
    expect(shortcutHelp('win32')).toBe('Write a modifier and a key joined with plus signs, for example Ctrl+Alt+J.');
    expect(showInFolderLabel('win32')).toBe('Show in folder');
    expect(showInFolderAria('a.pdf', 'win32')).toBe('Show a.pdf in folder');
    expect(withShortcut('Back', 'back', 'win32')).toBe('Back (Alt+Left)');
    expect(withShortcut('Forward', 'forward', 'win32')).toBe('Forward (Alt+Right)');
    expect(withShortcut('Reload', 'reload', 'win32')).toBe('Reload (Ctrl+R)');
    expect(withShortcut('All tools', 'home', 'win32')).toBe('All tools (Alt+Home)');
    expect(withShortcut('Downloads', 'downloads', 'win32')).toBe('Downloads (Ctrl+J)');
    expect(withShortcut('Reload', 'reload', 'win32')).not.toContain('Cmd');
  });

  it('names the Mac way on macOS', () => {
    expect(fileSourceName('darwin')).toBe('Finder');
    expect(defaultDownloadsText('darwin')).toBe('Your Downloads folder');
    expect(zoomHint(110, 'darwin')).toBe('110%. Change it with Command and plus or minus.');
    expect(shortcutHelp('darwin')).toContain('Command+Option+J');
    expect(showInFolderAria('a.pdf', 'darwin')).toBe('Show a.pdf in Finder');
    expect(withShortcut('Back', 'back', 'darwin')).toBe('Back (⌘[)');
  });

  it('names the Linux way on Linux', () => {
    expect(fileSourceName('linux')).toBe('the file manager');
    expect(defaultDownloadsText('linux')).toBe('Your Downloads folder');
    expect(zoomHint(100, 'linux')).toBe('100%. Change it with Ctrl and plus or minus.');
    expect(showInFolderAria('a.pdf', 'linux')).toBe('Show a.pdf in folder');
  });

  it('names a file with "$" patterns in it as it is written', () => {
    expect(showInFolderAria('report $& draft.pdf', 'win32')).toBe('Show report $& draft.pdf in folder');
    expect(showInFolderAria('a$`b$\'c$$d.pdf', 'win32')).toBe('Show a$`b$\'c$$d.pdf in folder');
    expect(showInFolderAria('$&.pdf', 'darwin')).toBe('Show $&.pdf in Finder');
    expect(showInFolderAria('$&.pdf', 'linux')).toBe('Show $&.pdf in folder');
  });
});

describe('find bar and developer tools hints', () => {
  it('read on Windows exactly as before and use Mac symbols on a Mac', () => {
    expect(keyLabel('Shift+Enter', 'win32')).toBe('Shift+Enter');
    expect(keyLabel('Enter', 'win32')).toBe('Enter');
    expect(shortcutLabel('devTools', 'win32')).toBe('F12');
    expect(keyLabel('Shift+Enter', 'linux')).toBe('Shift+Enter');
    expect(keyLabel('Shift+Enter', 'darwin')).toBe('⇧↩');
    expect(keyLabel('Enter', 'darwin')).toBe('↩');
    expect(shortcutLabel('devTools', 'darwin')).toBe('⌥⌘I');
  });

  it('shortens a home folder only where it recognises one', () => {
    expect(shortenHome('C:\\Users\\jane\\AppData\\Roaming\\Jellykit Desktop', 'win32')).toBe('%USERPROFILE%\\AppData\\Roaming\\Jellykit Desktop');
    expect(shortenHome('/Users/jane/Library/Application Support/Jellykit Desktop', 'darwin')).toBe('~/Library/Application Support/Jellykit Desktop');
    expect(shortenHome('/home/jane/.config/Jellykit Desktop', 'linux')).toBe('~/.config/Jellykit Desktop');
    // A redirected folder keeps its full path, and the Contact page then leaves out the note on
    // what the symbol stands for.
    const unc = '\\\\server\\share\\jane\\AppData\\Roaming\\Jellykit Desktop';
    expect(shortenHome(unc, 'win32')).toBe(unc);
  });
});

describe('downloadToolName', () => {
  it('formats tool and home paths in English and in two- or three-letter language folders', () => {
    expect(downloadToolName('/tools/pdf-merge/')).toBe('pdf merge');
    expect(downloadToolName('/de/tools/pdf-merge/')).toBe('pdf merge');
    expect(downloadToolName('/bho/tools/image-resize/')).toBe('image resize');
    expect(downloadToolName('/')).toBe('Home');
    expect(downloadToolName('/de/')).toBe('Home');
    expect(downloadToolName('/mai/')).toBe('Home');
    expect(downloadToolName('/pdf/')).toBe('/pdf/');
  });
});
