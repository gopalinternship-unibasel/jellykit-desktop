import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Download, FolderOpen, House, Menu, RotateCw, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { desktopOs, isMac, keyLabel, withShortcut } from '../../shared/platform';
import { languageName } from '../../shared/site-pages';
import type { LibraryStatus, Toast } from '../../shared/types';
import { libraryState, progressPercent } from '../lib/format';
import { queries, shell } from '../lib/shell';
import { toastLifetime } from '../lib/toast';

export const Route = createFileRoute('/toolbar')({ component: Toolbar });

function statusLabel(status: LibraryStatus): { text: string; tone: 'saved' | 'live' | 'none' | 'bad'; hint: string } {
  const state = libraryState(status);
  if (state === 'downloading') {
    const percent = progressPercent(status);
    const task = status.task;
    if (task?.kind === 'language' && task.language && status.complete) {
      return { text: `Saving ${languageName(task.language)}, ${percent}%`, tone: 'live', hint: `The ${languageName(task.language)} pages are being saved from the site.` };
    }
    if (status.complete) return { text: `Updating saved copy, ${percent}%`, tone: 'live', hint: 'A newer version of the site is being saved. The copy you have keeps working meanwhile.' };
    return {
      text: `Saving for offline, ${percent}%`,
      tone: 'live',
      hint: status.progress.phase === 'pack' ? 'The English pages are being downloaded from GitHub.' : 'The English pages are being saved to this computer.',
    };
  }
  const usable = state === 'ready' || state === 'update';
  const saved = status.languages.map((l) => languageName(l)).join(', ');
  if (status.workOffline) {
    return usable
      ? { text: 'Working offline', tone: 'saved', hint: `Saved pages (${saved}) are served from this computer.` }
      : { text: 'Working offline, nothing saved', tone: 'bad', hint: 'The pages are not saved yet. Turn off “Work offline” to load them.' };
  }
  if (!status.online) {
    return usable
      ? { text: 'No connection, saved pages work', tone: 'saved', hint: `Saved pages (${saved}) are served from this computer.` }
      : { text: 'No connection', tone: 'bad', hint: 'Only pages you have already opened are available.' };
  }
  if (state === 'ready') return { text: 'Saved for offline', tone: 'saved', hint: `Saved pages (${saved}) work without a connection.` };
  if (state === 'update') {
    return {
      text: 'Update available',
      tone: 'live',
      hint: status.waitingForPack ? 'The site has changed. The saved copy is updated when GitHub has the new English pages.' : 'The site has changed since it was saved.',
    };
  }
  if (state === 'partial') return { text: 'Partly saved for offline', tone: 'none', hint: 'Open the offline library to save the English pages.' };
  return { text: 'Not saved for offline', tone: 'none', hint: 'Open the offline library to save the English pages.' };
}

function Toolbar() {
  const nav = useQuery(queries.nav()).data;
  const status = useQuery(queries.libraryStatus()).data;
  const downloads = useQuery(queries.downloads()).data;

  const [toast, setToast] = useState<Toast | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focusInside, setFocusInside] = useState(false);
  const [findText, setFindText] = useState('');
  const findInput = useRef<HTMLInputElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const findActive = nav?.find.active ?? false;
  // The find bar and the toast share the middle slot. A toast that arrives while the find bar
  // is open waits, with its timer stopped, and appears when the find bar closes.
  const toastShown = toast !== null && !findActive;

  useEffect(() => {
    document.documentElement.classList.add('is-toolbar');
    return () => document.documentElement.classList.remove('is-toolbar');
  }, []);

  useEffect(() => shell.on('toast', (next) => setToast(next)), []);

  // The timer runs only while the toast can be seen and nobody is reading it: it stops while
  // the pointer or the keyboard focus is on the toast and starts again when they leave.
  const lifetime = toast ? toastLifetime(toast) : null;
  useEffect(() => {
    if (!toastShown || lifetime === null || hovered || focusInside) return;
    const timer = window.setTimeout(() => setToast(null), lifetime);
    return () => window.clearTimeout(timer);
  }, [toast, toastShown, lifetime, hovered, focusInside]);

  // A toast that goes away takes no mouseleave or blur with it, so the pause is reset here.
  useEffect(() => {
    if (toastShown) return;
    setHovered(false);
    setFocusInside(false);
  }, [toastShown]);

  // F6 in the main window moves the keyboard into the toolbar; the main process then asks for
  // the first button to take the focus.
  // A Mac has no Menu button (its menu bar is always on screen), so F6 lands on the first
  // enabled button that can be seen; a hidden one would take the focus out of sight.
  useEffect(
    () =>
      shell.on('toolbar:focus', () => {
        if (menuButton.current) {
          menuButton.current.focus();
          return;
        }
        const buttons = [...document.querySelectorAll<HTMLButtonElement>('.bar button:not(:disabled)')];
        buttons.find((b) => (b.checkVisibility ? b.checkVisibility() : b.offsetParent !== null))?.focus();
      }),
    [],
  );

  useEffect(
    () =>
      shell.on('find:focus', () => {
        // The bar may only just have been rendered.
        window.requestAnimationFrame(() => {
          findInput.current?.focus();
          findInput.current?.select();
        });
      }),
    [],
  );
  useEffect(() => {
    if (findActive) findInput.current?.focus();
    else setFindText('');
  }, [findActive]);

  const runToastAction = () => {
    const action = toast?.action;
    if (!action) return;
    setToast(null);
    if ((action.command === 'download:show' || action.command === 'download:open') && action.arg) {
      const show = action.command === 'download:show';
      // False when the file has gone, or when the system has no program to open it with.
      const failed = () =>
        setToast({
          id: `file-${Date.now()}`,
          kind: 'error',
          text: show ? 'The file is no longer where it was saved.' : 'The file could not be opened.',
          action: { label: 'Downloads', command: 'panel:downloads' },
        });
      void shell.invoke(show ? 'downloads:show' : 'downloads:open', action.arg).then((ok) => {
        if (!ok) failed();
      }, failed);
    } else if (action.command === 'panel:library') void shell.invoke('app:openPanel', 'library');
    else if (action.command === 'library:addLanguage' && action.arg) void shell.invoke('library:addLanguage', action.arg);
    else if (action.command === 'panel:downloads') void shell.invoke('app:openPanel', 'downloads');
  };

  const openMenu = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    void shell.invoke('menu:popup', { x: Math.round(box.left), y: Math.round(box.bottom + 2) });
  };

  const onFindKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (findText) void shell.invoke('find:query', findText, { forward: !event.shiftKey, findNext: true });
    } else if (event.key === 'Escape') {
      event.preventDefault();
      void shell.invoke('find:stop');
    }
  };

  const label = status ? statusLabel(status) : null;
  const activeDownloads = downloads?.filter((d) => d.state === 'progressing').length ?? 0;
  const title = (nav?.title ?? '').replace(/\s*[|·-]\s*Jellykit.*$/i, '') || 'Jellykit';

  return (
    <header className={`bar bar--${desktopOs(shell.platform)}`} data-fullscreen={nav?.fullScreen ?? false} data-focused={nav?.focused ?? true} data-busy={findActive || toastShown}>
      {/* Always present, so that screen readers notice when text is put into it. */}
      <div className="visually-hidden" role="status">
        {toast ? <span key={toast.id}>{toast.text}</span> : null}
      </div>
      <div className="bar__group">
        {isMac(shell.platform) ? null : (
          <button ref={menuButton} type="button" className="icon-btn" title="Menu" aria-label="Menu" onClick={openMenu}>
            <Menu size={17} aria-hidden />
          </button>
        )}
        <button type="button" className="icon-btn" title={withShortcut('Back', 'back', shell.platform)} aria-label="Back" disabled={!nav?.canGoBack} onClick={() => void shell.invoke('nav:back')}>
          <ArrowLeft size={17} aria-hidden />
        </button>
        <button type="button" className="icon-btn bar__extra" title={withShortcut('Forward', 'forward', shell.platform)} aria-label="Forward" disabled={!nav?.canGoForward} onClick={() => void shell.invoke('nav:forward')}>
          <ArrowRight size={17} aria-hidden />
        </button>
        <button type="button" className="icon-btn bar__extra" title={withShortcut('Reload', 'reload', shell.platform)} aria-label="Reload" onClick={() => void shell.invoke('nav:reload')}>
          <RotateCw size={16} aria-hidden className={nav?.loading ? 'spin' : undefined} />
        </button>
        <button type="button" className="icon-btn bar__extra" title={withShortcut('All tools', 'home', shell.platform)} aria-label="Home" onClick={() => void shell.invoke('nav:home')}>
          <House size={16} aria-hidden />
        </button>
      </div>

      <div className="bar__middle">
        {findActive ? (
          <div className="find" role="search">
            <input
              ref={findInput}
              className="find__input"
              type="text"
              value={findText}
              placeholder="Find on this page"
              aria-label="Find on this page"
              spellCheck={false}
              onChange={(e) => {
                setFindText(e.target.value);
                void shell.invoke('find:query', e.target.value, { forward: true, findNext: false });
              }}
              onKeyDown={onFindKey}
            />
            <span className="find__count" aria-live="polite">
              {findText ? (nav && nav.find.matches > 0 ? `${nav.find.current} of ${nav.find.matches}` : 'No matches') : ''}
            </span>
            <button type="button" className="icon-btn find__step" title={`Previous match (${keyLabel('Shift+Enter', shell.platform)})`} aria-label="Previous match" disabled={!findText} onClick={() => void shell.invoke('find:query', findText, { forward: false, findNext: true })}>
              <ChevronUp size={16} aria-hidden />
            </button>
            <button type="button" className="icon-btn find__step" title={`Next match (${keyLabel('Enter', shell.platform)})`} aria-label="Next match" disabled={!findText} onClick={() => void shell.invoke('find:query', findText, { forward: true, findNext: true })}>
              <ChevronDown size={16} aria-hidden />
            </button>
            <button type="button" className="icon-btn" title="Close (Esc)" aria-label="Close find" onClick={() => void shell.invoke('find:stop')}>
              <X size={16} aria-hidden />
            </button>
          </div>
        ) : toast ? (
          <div
            className={`toast toast--${toast.kind}`}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onFocus={() => setFocusInside(true)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocusInside(false);
            }}
          >
            <span className="toast__text" title={toast.text}>
              {toast.text}
            </span>
            {toast.action ? (
              <button type="button" className="text-btn" onClick={runToastAction}>
                {toast.action.label}
              </button>
            ) : null}
            <button type="button" className="icon-btn icon-btn--small" aria-label="Dismiss" onClick={() => setToast(null)}>
              <X size={14} aria-hidden />
            </button>
          </div>
        ) : (
          <div className="bar__title" title={title}>
            {title}
          </div>
        )}
      </div>

      <div className="bar__group bar__group--end">
        {label ? (
          <button type="button" className="status" title={label.hint} aria-label={label.text} onClick={() => void shell.invoke('app:openPanel', 'library')}>
            <span className={`cell cell--${label.tone}`} aria-hidden />
            <span className="status__text">{label.text}</span>
          </button>
        ) : null}
        <button type="button" className="icon-btn" title="Open files in this tool" aria-label="Open files" onClick={() => void shell.invoke('app:openFiles')}>
          <FolderOpen size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={withShortcut('Downloads', 'downloads', shell.platform)}
          aria-label={activeDownloads > 0 ? `Downloads, ${activeDownloads} in progress` : 'Downloads'}
          onClick={() => void shell.invoke('app:openPanel', 'downloads')}
        >
          <Download size={16} aria-hidden />
          {activeDownloads > 0 ? <span className="badge" aria-hidden /> : null}
        </button>
      </div>
    </header>
  );
}
