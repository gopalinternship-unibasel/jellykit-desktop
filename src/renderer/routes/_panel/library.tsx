import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useCallback } from 'react';
import type { LibraryStatus } from '../../../shared/types';
import { ActionError, LoadError } from '../../components/Problems';
import { ShelfMap } from '../../components/ShelfMap';
import { ToolsTable } from '../../components/ToolsTable';
import { languageName, sortLanguages } from '../../../shared/site-pages';
import { formatBytes, formatCount, formatWhen, libraryState, missingSummary, progressPercent, syncErrorNotice } from '../../lib/format';
import { queries, shell } from '../../lib/shell';
import { useAction } from '../../lib/use-action';

export const Route = createFileRoute('/_panel/library')({ component: LibraryPage });

/** "English", "English and German", "English, German and French". */
const listFormat = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' });
const namesOf = (codes: string[]) => listFormat.format(codes.map((c) => languageName(c)));

function headline(status: LibraryStatus): { title: string; detail: string } {
  const state = libraryState(status);
  const pages = `${formatCount(status.routesCached)} of ${formatCount(status.routesTotal)} pages`;
  const p = status.progress;
  switch (state) {
    case 'downloading': {
      const task = status.task;
      const name = task?.language ? languageName(task.language) : '';
      if (p.phase === 'pack') {
        return {
          title: task?.kind === 'update' || task?.kind === 'language' ? 'Updating the saved copy' : 'Saving the English pages',
          detail:
            p.total > 0
              ? `Downloading the English pages from GitHub: ${formatBytes(p.done)} of ${formatBytes(p.total)}. You can keep using the tools meanwhile.`
              : 'Checking GitHub for the English pages…',
        };
      }
      const counted = `${formatCount(p.done)} of ${formatCount(p.total)} files so far`;
      if (task?.kind === 'english') return { title: 'Saving the English pages', detail: `${counted}. You can keep using the tools meanwhile.` };
      if (task?.kind === 'language' && status.complete) {
        return { title: `Saving the ${name} pages`, detail: `${counted}, ${formatBytes(p.bytes)} downloaded from the site. The saved pages keep working meanwhile.` };
      }
      // With a complete copy already saved this is an update: the saved copy stays in use,
      // untouched, until every file of the new version is on disk.
      return status.complete
        ? { title: 'Updating the saved copy', detail: `${counted}, ${formatBytes(p.bytes)} downloaded. The copy you have keeps working until the new version is complete.` }
        : { title: 'Saving pages to this computer', detail: `${counted}, ${formatBytes(p.bytes)} downloaded. You can keep using the tools meanwhile.` };
    }
    case 'ready':
      return {
        title: `${namesOf(status.languages)} ${status.languages.length === 1 ? 'is' : 'are'} saved on this computer`,
        detail: `${formatCount(status.routesTotal)} pages work without a connection.`,
      };
    case 'update':
      return {
        title: 'The site has changed since it was saved',
        detail: status.waitingForPack
          ? 'The saved copy still works offline. It is updated when the English pages of the new version are on GitHub, usually within the hour.'
          : 'The saved copy still works offline. Update it to get the new version of the tools.',
      };
    case 'partial':
      return {
        title: `${pages} are saved`,
        detail: 'The pages that are missing need a connection. Save the English pages to use the tools offline.',
      };
    default:
      return {
        title: 'Nothing is saved for offline use yet',
        detail: 'Save the English pages once, and they work without a connection. They come from the app’s GitHub page. Other languages can be added below.',
      };
  }
}

/** Why the primary button is greyed out, or null when it is not. */
function blockedReason(status: LibraryStatus, state: ReturnType<typeof libraryState>): string | null {
  if (status.workOffline) return `Turn off “Work offline” below to ${state === 'ready' ? 'check for a newer version' : 'download'}.`;
  if (!status.online) {
    return state === 'ready'
      ? 'There is no connection at the moment, so a newer version cannot be looked for. The saved copy keeps working.'
      : 'There is no connection at the moment. Downloading starts working again when you are back online.';
  }
  return null;
}

function LibraryPage() {
  const statusQuery = useQuery(queries.libraryStatus());
  const status = statusQuery.data;
  const running = status?.progress.running ?? false;
  const tools = useQuery(queries.tools(running ? 2000 : false));
  const action = useAction();
  const { run } = action;

  const openTool = useCallback((path: string) => run(() => shell.invoke('nav:go', path)), [run]);

  if (!status) {
    return statusQuery.isError ? <LoadError what="The state of the offline library" onRetry={() => void statusQuery.refetch()} /> : <p className="empty">Reading the library…</p>;
  }

  const state = libraryState(status);
  const { title, detail } = headline(status);
  const blocked = status.workOffline || !status.online;
  const reason = !running ? blockedReason(status, state) : null;
  const current = status.progress.current;
  const currentTool = current && /^\/tools\/[^/]+\/$/.test(current) ? current : null;

  return (
    <div className="page">
      <section className="hero" aria-labelledby="library-title">
        <h1 id="library-title" className="hero__title">
          {title}
        </h1>
        <p className="hero__detail">{detail}</p>

        {running ? (
          <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent(status)} aria-label="Saving the site">
            <div className="meter__fill" style={{ width: `${progressPercent(status)}%` }} />
          </div>
        ) : null}

        {status.progress.phase === 'error' && status.progress.error ? (
          <p className="notice notice--bad" role="alert">
            {syncErrorNotice(status.progress.error, status.online)}
          </p>
        ) : null}
        {reason ? (
          <p className="notice" id="library-blocked">
            {reason}
          </p>
        ) : null}
        <ActionError error={action.error} onDismiss={action.dismiss} />

        <div className="hero__actions">
          {running ? (
            <button type="button" className="btn" onClick={() => run(() => shell.invoke('library:cancel'))}>
              Stop
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--primary"
              disabled={blocked}
              aria-describedby={reason ? 'library-blocked' : undefined}
              onClick={() => run(() => shell.invoke('library:sync', { force: false }))}
            >
              {state === 'ready' ? 'Check for a newer version' : state === 'update' ? 'Update the saved copy' : 'Save the English pages'}
            </button>
          )}
          {!running && status.files > 0 ? (
            <button type="button" className="btn" onClick={() => run(() => shell.invoke('library:clear'))}>
              Remove the saved copy
            </button>
          ) : null}
        </div>

        <dl className="facts">
          <div>
            <dt>Size on disk</dt>
            <dd>{formatBytes(status.diskBytes)}</dd>
          </div>
          <div>
            <dt>Files</dt>
            <dd>{formatCount(status.files)}</dd>
          </div>
          <div>
            <dt>Last saved</dt>
            <dd>{formatWhen(status.syncedAt)}</dd>
          </div>
          <div>
            <dt>Site version</dt>
            <dd title={status.buildId ?? undefined}>{status.buildId ? status.buildId.slice(0, 8) : 'Not saved'}</dd>
          </div>
          <div>
            <dt>English pages from</dt>
            <dd>{status.englishFrom === 'github' ? 'GitHub' : status.englishFrom === 'site' ? 'The site' : 'Not saved'}</dd>
          </div>
        </dl>

        <div className="switches">
          <label className="check">
            <input type="checkbox" checked={status.autoSync} onChange={(e) => run(() => shell.invoke('settings:set', { offline: { autoSync: e.target.checked } }))} />
            <span>Save and update automatically: the English pages, new versions, and a language when you open its pages</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={status.workOffline} onChange={(e) => run(() => shell.invoke('settings:set', { offline: { workOffline: e.target.checked } }))} />
            <span>Work offline: never use the network for the site’s files</span>
          </label>
        </div>

        {status.missing.length > 0 && !running ? (
          <details className="missing">
            <summary>{missingSummary(status.missing.length)}</summary>
            <ul>
              {status.missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <Languages status={status} disabled={blocked || running} onAdd={(code) => run(() => shell.invoke('library:addLanguage', code))} onRemove={(code) => run(() => shell.invoke('library:removeLanguage', code))} />

      <section aria-labelledby="map-title">
        <h2 id="map-title" className="section-title">
          What is saved
        </h2>
        {tools.data && tools.data.length > 0 ? (
          <p className="map-note">
            One square per tool. Each of the {formatCount(tools.data.length)} tools is shown once, under its main category. Click a square to open the tool.
            {/* A square fills when the tool's page is saved, which is early in a download; the scripts the tools share come after. */}
            {status && !status.complete ? ' A square fills as soon as the tool’s own page is saved. The tools work without a connection once the whole download has finished.' : null}
          </p>
        ) : null}
        {tools.data && tools.data.length > 0 ? (
          <ShelfMap tools={tools.data} currentPath={currentTool} onOpen={openTool} />
        ) : tools.isError && !tools.data ? (
          <LoadError what="The list of tools" onRetry={() => void tools.refetch()} />
        ) : (
          <p className="empty">
            {tools.isPending ? 'Reading the list of tools…' : 'The list of tools has not been loaded yet. It appears after the first visit to the site with a connection.'}
          </p>
        )}
      </section>

      {tools.data && tools.data.length > 0 ? (
        <section aria-labelledby="tools-title">
          <h2 id="tools-title" className="section-title">
            All tools
          </h2>
          <ToolsTable tools={tools.data} onOpen={openTool} />
        </section>
      ) : null}
    </div>
  );
}

/** The site's languages, each with its state and a button to save or remove it. */
function Languages({ status, disabled, onAdd, onRemove }: { status: LibraryStatus; disabled: boolean; onAdd: (code: string) => void; onRemove: (code: string) => void }) {
  const codes = sortLanguages(['en', ...status.siteLanguages, ...status.languages]);
  const saving = status.progress.running ? (status.task?.kind === 'english' ? 'en' : status.task?.language) : null;
  return (
    <section aria-labelledby="languages-title">
      <h2 id="languages-title" className="section-title">
        Languages
      </h2>
      <p className="map-note">
        The English pages come from the app’s GitHub page. Other languages come from the site, when you save them here or open their pages while
        online with automatic saving on.
      </p>
      <ul className="langs">
        {codes.map((code) => {
          const name = languageName(code);
          const own = nativeName(code);
          const saved = status.languages.includes(code);
          const state =
            saving === code ? 'Saving…' : saved ? (code === 'en' ? (status.englishFrom === 'github' ? 'Saved, from GitHub' : 'Saved, from the site') : 'Saved') : 'Not saved';
          return (
            <li key={code} className="row">
              <span>
                <strong lang="en">{name}</strong>
                {own && own !== name ? (
                  <span className="langs__own" lang={code}>
                    {' '}
                    {own}
                  </span>
                ) : null}
                <span className="langs__state"> · {state}</span>
              </span>
              {code === 'en' ? null : saved ? (
                <button type="button" className="btn btn--small" disabled={status.progress.running} onClick={() => onRemove(code)} aria-label={`Remove the ${name} pages`}>
                  Remove
                </button>
              ) : (
                <button type="button" className="btn btn--small" disabled={disabled} onClick={() => onAdd(code)} aria-label={`Save the ${name} pages`}>
                  Save
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The language's name in that language ("Deutsch" for de), or null. */
function nativeName(code: string): string | null {
  try {
    return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? null;
  } catch {
    return null;
  }
}
