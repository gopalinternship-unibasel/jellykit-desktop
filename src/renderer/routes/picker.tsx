import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { desktopOs, osName } from '../../shared/platform';
import type { CaptureSource } from '../../shared/types';
import { LoadError } from '../components/Problems';
import { queries, shell } from '../lib/shell';

export const Route = createFileRoute('/picker')({
  validateSearch: (search: Record<string, unknown>) => ({ request: typeof search.request === 'string' ? search.request : '' }),
  component: PickerPage,
});

interface GridProps {
  title: string;
  sources: CaptureSource[];
  selected: string | null;
  /** The one source that is in the tab order (roving tabindex across both groups). */
  focusId: string | null;
  onSelect: (id: string) => void;
  onConfirm: (id: string) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>, id: string) => void;
  register: (id: string, element: HTMLButtonElement | null) => void;
}

function SourceGrid({ title, sources, selected, focusId, onSelect, onConfirm, onKeyDown, register }: GridProps) {
  if (sources.length === 0) return null;
  return (
    <section>
      <h2 className="section-title">{title}</h2>
      <div className="sources" role="radiogroup" aria-label={title}>
        {sources.map((source) => (
          <button
            type="button"
            key={source.id}
            role="radio"
            aria-checked={selected === source.id}
            tabIndex={source.id === focusId ? 0 : -1}
            ref={(element) => register(source.id, element)}
            className="source"
            onClick={() => onSelect(source.id)}
            onDoubleClick={() => onConfirm(source.id)}
            onKeyDown={(event) => onKeyDown(event, source.id)}
          >
            <span className="source__thumb">
              <img src={source.thumbnail} alt="" />
            </span>
            <span className="source__name">
              {source.appIcon ? <img src={source.appIcon} alt="" width={16} height={16} /> : null}
              <span>{source.name}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function PickerPage() {
  const { request: requestId } = Route.useSearch();
  const request = useQuery(queries.picker(requestId));
  const [selected, setSelected] = useState<string | null>(null);
  const [withAudio, setWithAudio] = useState(true);
  // Electron records the system's sound ("loopback") on Windows only, so the choice is offered
  // there alone; the main process never adds it elsewhere either.
  const systemAudio = desktopOs(shell.platform) === 'win32';
  const audioRequested = request.data?.audioRequested ?? false;

  const sources = request.data?.sources ?? [];
  const screens = sources.filter((s) => s.kind === 'screen');
  const windows = sources.filter((s) => s.kind === 'window');
  // Screens first, then windows: the order the arrow keys move through.
  const ordered = [...screens, ...windows];
  const focusId = selected ?? ordered[0]?.id ?? null;

  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const register = (id: string, element: HTMLButtonElement | null) => {
    if (element) buttons.current.set(id, element);
    else buttons.current.delete(id);
  };

  // The two groups act as one set of radio buttons: one tab stop, and the arrow keys move the
  // choice (and the focus) through every screen and window.
  const onSourceKey = (event: ReactKeyboardEvent<HTMLButtonElement>, id: string) => {
    const at = ordered.findIndex((s) => s.id === id);
    let next = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (at + 1) % ordered.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (at - 1 + ordered.length) % ordered.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = ordered.length - 1;
    const target = ordered[next];
    if (!target) return;
    event.preventDefault();
    setSelected(target.id);
    buttons.current.get(target.id)?.focus();
  };

  // Start with the focus on the chosen source, or the first, so the keyboard can begin at once.
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current || !focusId) return;
    const element = buttons.current.get(focusId);
    if (!element) return;
    focused.current = true;
    element.focus();
  }, [focusId]);

  useEffect(() => {
    if (selected === null && screens.length === 1 && screens[0]) setSelected(screens[0].id);
  }, [screens, selected]);

  const choose = (sourceId: string | null) => void shell.invoke('picker:choose', requestId, sourceId, systemAudio && withAudio && audioRequested);

  useEffect(() => {
    document.title = 'Choose what to record - Jellykit Desktop';
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void shell.invoke('picker:choose', requestId, null, false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [requestId]);

  if (request.isPending) return <p className="empty">Looking for screens and windows…</p>;
  if (request.isError) {
    return (
      <div className="picker">
        <div className="picker__body">
          <LoadError what="The list of screens and windows" onRetry={() => void request.refetch()} />
        </div>
        <div className="picker__foot">
          <span />
          <button type="button" className="btn" onClick={() => choose(null)}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="picker">
      <div className="picker__body">
        <h1 className="hero__title hero__title--small">Choose what to record</h1>
        <p className="hero__detail">The recording is made by the tool in this app and stays on this computer.</p>
        {sources.length === 0 ? <p className="empty">No screen or window can be recorded right now.</p> : null}
        <SourceGrid title="Whole screen" sources={screens} selected={selected} focusId={focusId} onSelect={setSelected} onConfirm={choose} onKeyDown={onSourceKey} register={register} />
        <SourceGrid title="A window" sources={windows} selected={selected} focusId={focusId} onSelect={setSelected} onConfirm={choose} onKeyDown={onSourceKey} register={register} />
      </div>
      <div className="picker__foot">
        {audioRequested && systemAudio ? (
          <label className="check">
            <input type="checkbox" checked={withAudio} onChange={(e) => setWithAudio(e.target.checked)} />
            <span>Also record system audio</span>
          </label>
        ) : audioRequested ? (
          <span className="help">System audio cannot be recorded on {osName(shell.platform)}.</span>
        ) : (
          <span />
        )}
        <div className="row__buttons">
          <button type="button" className="btn" onClick={() => choose(null)}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary" disabled={!selected} onClick={() => choose(selected)}>
            Record this
          </button>
        </div>
      </div>
    </div>
  );
}
