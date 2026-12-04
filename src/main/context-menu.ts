import { Menu, clipboard, type ContextMenuParams, type MenuItemConstructorOptions, type WebContents } from 'electron';
import type { AppContext } from './context';
import type { MainWindow } from './main-window';

/** Right-click menu for the site view: editing, links, images, spelling and navigation. */
export function showSiteContextMenu(ctx: AppContext, window: MainWindow, wc: WebContents, params: ContextMenuParams): void {
  const items: MenuItemConstructorOptions[] = [];
  const sep = () => {
    if (items.length && items[items.length - 1]!.type !== 'separator') items.push({ type: 'separator' });
  };

  if (params.misspelledWord) {
    for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
      items.push({ label: suggestion, click: () => wc.replaceMisspelling(suggestion) });
    }
    items.push({
      label: 'Add to Dictionary',
      click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord),
    });
    sep();
  }

  if (params.linkURL) {
    const external = !ctx.isSiteUrl(params.linkURL);
    if (external) items.push({ label: 'Open Link in Browser', click: () => ctx.openExternal(params.linkURL) });
    else items.push({ label: 'Open Link', click: () => window.openSiteLink(params.linkURL) });
    items.push({ label: 'Copy Link Address', click: () => clipboard.writeText(params.linkURL) });
    sep();
  }

  if (params.mediaType === 'image' && params.hasImageContents) {
    items.push({ label: 'Copy Image', click: () => wc.copyImageAt(params.x, params.y) });
    if (params.srcURL) items.push({ label: 'Save Image As…', click: () => wc.downloadURL(params.srcURL) });
    sep();
  }

  if (params.isEditable) {
    items.push(
      { role: 'undo', enabled: params.editFlags.canUndo },
      { role: 'redo', enabled: params.editFlags.canRedo },
      { type: 'separator' },
      { role: 'cut', enabled: params.editFlags.canCut },
      { role: 'copy', enabled: params.editFlags.canCopy },
      { role: 'paste', enabled: params.editFlags.canPaste },
      { role: 'selectAll', enabled: params.editFlags.canSelectAll },
    );
    sep();
  } else if (params.selectionText.trim()) {
    items.push({ role: 'copy' }, { role: 'selectAll' });
    sep();
  }

  if (!params.isEditable && !params.linkURL && params.mediaType === 'none' && !params.selectionText.trim()) {
    items.push(
      { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => window.back() },
      { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => window.forward() },
      { label: 'Reload', click: () => window.reload() },
    );
    sep();
  }

  if (ctx.settings.value.advanced.devTools) {
    items.push({ label: 'Inspect', click: () => wc.inspectElement(params.x, params.y) });
  }

  while (items.length && items[items.length - 1]!.type === 'separator') items.pop();
  if (items.length === 0) return;
  Menu.buildFromTemplate(items).popup({ window: window.win });
}
