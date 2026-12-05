import { useForm } from '@tanstack/react-form';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { isAccelerator, normalizeAccelerator } from '../../../shared/settings-schema';
import { osName, shortcutLabel } from '../../../shared/platform';
import type { PermissionChoice, Settings, ShellTheme, StartPage } from '../../../shared/types';
import { ActionError, LoadError } from '../../components/Problems';
import { defaultDownloadsText, describeError, shortcutHelp, zoomHint } from '../../lib/format';
import { createSaveQueue, patchFor, shouldCopyExternal, toForm, type FormField, type FormValues } from '../../lib/settings-form';
import { queries, shell } from '../../lib/shell';
import { useAction } from '../../lib/use-action';

export const Route = createFileRoute('/_panel/settings')({ component: SettingsPage });

const PERMISSION_CHOICES: Array<[PermissionChoice, string]> = [
  ['ask', 'Ask each time'],
  ['allow', 'Always allow'],
  ['deny', 'Never allow'],
];

const PERMISSIONS = [
  { name: 'camera', label: 'Camera', help: null },
  { name: 'microphone', label: 'Microphone', help: null },
  { name: 'clipboard', label: 'Clipboard', help: 'Used by the Paste buttons of the tools. Copying to the clipboard never needs permission.' },
] as const;

/** How long a change waits for the next one before it is saved. */
const SAVE_DELAY_MS = 200;

/** A value copied in from outside: it is already saved, so it must not be saved again or validated. */
const QUIET = { dontRunListeners: true, dontUpdateMeta: true, dontValidate: true } as const;

const SHORTCUT_HELP = shortcutHelp(shell.platform);
const shortcutError = (value: string): string | undefined => {
  const normal = normalizeAccelerator(value, shell.platform);
  return normal === '' || isAccelerator(normal, shell.platform) ? undefined : SHORTCUT_HELP;
};

function SettingsPage() {
  const query = useQuery(queries.settings());
  if (query.isError && !query.data) return <LoadError what="Your settings" onRetry={() => void query.refetch()} />;
  if (!query.data) return <p className="empty">Reading your settings…</p>;
  return <SettingsForm settings={query.data} />;
}

function SettingsForm({ settings }: { settings: Settings }) {
  const action = useAction();
  const [saveError, setSaveError] = useState<string | null>(null);

  // The value of each field that was last sent to the main process, or last received from it.
  // A field that still shows this value has no change of the person's own waiting.
  const saved = useRef<FormValues>(toForm(settings));

  // Fields with a change that was sent and has not been answered yet (field -> number of
  // changes under way). The app also saves settings by itself (the last page, the zoom), and
  // such a push may already be on its way with the old value of the field.
  const unanswered = useRef(new Map<FormField, number>());
  // Set further down, once the form exists.
  const applyRef = useRef<(next: Settings) => void>(() => undefined);
  const commitRef = useRef<() => void>(() => undefined);

  // Each field is saved on its own, so a field that is not ready (a half-written shortcut)
  // never holds back the others.
  const [queue] = useState(() =>
    createSaveQueue((field, value) => {
      saved.current = { ...saved.current, [field]: value };
      setSaveError(null);
      unanswered.current.set(field, (unanswered.current.get(field) ?? 0) + 1);
      const answered = () => {
        const left = (unanswered.current.get(field) ?? 1) - 1;
        if (left > 0) unanswered.current.set(field, left);
        else unanswered.current.delete(field);
      };
      shell.invoke('settings:set', patchFor(field, value)).then(
        (result) => {
          answered();
          // What was really stored, for example a shortcut in its normal spelling.
          applyRef.current(result);
        },
        (e: unknown) => {
          answered();
          setSaveError(describeError(e));
        },
      );
    }, SAVE_DELAY_MS),
  );

  const form = useForm({
    defaultValues: toForm(settings),
    // Settings apply as soon as they are changed; there is no Save button. The shortcut is
    // the exception: it is saved on blur or Enter (see commitShortcut), because a pause while
    // typing "Ctrl+Alt+J" would otherwise register "Ctrl+A" for the whole system.
    listeners: {
      onChange: ({ formApi, fieldApi }) => {
        const field = fieldApi.name as FormField;
        if (field === 'globalToggle') return;
        queue.queue(field, formApi.getFieldValue(field));
      },
    },
  });

  // A change made just before the window closes or the page is left is still saved.
  useEffect(() => {
    const flush = () => {
      // The shortcut is only saved on blur or Enter, and a closing window sends neither.
      commitRef.current();
      queue.flush();
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, [queue]);

  const commitShortcut = () => {
    const typed = form.getFieldValue('globalToggle');
    const normal = normalizeAccelerator(typed, shell.platform);
    // Show the text in the form it is stored in, for example "Ctrl+Alt+J" for "ctrl + alt + j".
    if (normal !== typed) form.setFieldValue('globalToggle', normal, QUIET);
    if (shortcutError(normal) || normal === saved.current.globalToggle) return;
    queue.queue('globalToggle', normal);
    queue.flush();
  };
  commitRef.current = commitShortcut;

  // A setting changed elsewhere (the menu, the Library page, another window) shows up here
  // too, but only in a field the person is not in the middle of changing.
  const applyExternal = (incoming: Settings) => {
    const next = toForm(incoming) as Record<FormField, unknown>;
    const last = saved.current as Record<FormField, unknown>;
    for (const key of Object.keys(next) as FormField[]) {
      if (unanswered.current.has(key)) {
        // The answer to the change under way brings the value that counts.
        next[key] = last[key];
      } else if (shouldCopyExternal(form.getFieldValue(key), last[key], next[key])) {
        form.setFieldValue(key, next[key] as never, QUIET);
      }
    }
    saved.current = next as unknown as FormValues;
  };
  applyRef.current = applyExternal;
  useEffect(() => {
    applyRef.current(settings);
  }, [settings]);

  return (
    <form
      className="page page--narrow"
      onSubmit={(e) => {
        // Enter in the shortcut field is handled by the field itself.
        e.preventDefault();
      }}
    >
      <section className="hero" aria-labelledby="settings-title">
        <h1 id="settings-title" className="hero__title">
          Settings
        </h1>
        <p className="hero__detail">Changes apply straight away. These settings belong to this app; the tools’ own settings (theme, recent files, saved data) are under Go, Tool Settings.</p>
        {saveError ? (
          <p className="notice notice--bad" role="alert">
            A setting could not be saved: {saveError}
          </p>
        ) : null}
        <ActionError error={action.error} onDismiss={action.dismiss} />
      </section>

      <fieldset className="group">
        <legend>Saving files</legend>
        <form.Field name="askEachTime">
          {(field) => (
            <label className="check">
              <input type="checkbox" checked={field.state.value} onChange={(e) => field.handleChange(e.target.checked)} />
              <span>Ask where to save each file</span>
            </label>
          )}
        </form.Field>
        <div className="row">
          <div>
            <div className="row__label">Downloads folder</div>
            <div className="row__value">{settings.downloads.directory ?? defaultDownloadsText(shell.platform)}</div>
          </div>
          <div className="row__buttons">
            <button type="button" className="btn btn--small" onClick={() => action.run(() => shell.invoke('settings:chooseDownloadDir'))}>
              Choose a folder
            </button>
            {settings.downloads.directory ? (
              <button type="button" className="btn btn--small" onClick={() => action.run(() => shell.invoke('settings:set', { downloads: { directory: null } }))}>
                Use the default
              </button>
            ) : null}
          </div>
        </div>
      </fieldset>

      <fieldset className="group">
        <legend>Offline library</legend>
        <form.Field name="autoSync">
          {(field) => (
            <label className="check">
              <input type="checkbox" checked={field.state.value} onChange={(e) => field.handleChange(e.target.checked)} />
              <span>Save and update automatically: the English pages, new versions, and a language when you open its pages</span>
            </label>
          )}
        </form.Field>
        <form.Field name="workOffline">
          {(field) => (
            <label className="check">
              <input type="checkbox" checked={field.state.value} onChange={(e) => field.handleChange(e.target.checked)} />
              <span>Work offline: never use the network for the site’s files</span>
            </label>
          )}
        </form.Field>
      </fieldset>

      <fieldset className="group">
        <legend>When the app starts</legend>
        <form.Field name="startPage">
          {(field) => (
            <label className="row row--control">
              <span className="row__label">Open</span>
              <select className="select" value={field.state.value} onChange={(e) => field.handleChange(e.target.value as StartPage)}>
                <option value="home">All tools (home)</option>
                <option value="last">The page I was on last time</option>
                <option value="recent">Recent</option>
                <option value="favorites">Favorites</option>
              </select>
            </label>
          )}
        </form.Field>
      </fieldset>

      <fieldset className="group">
        <legend>Camera, microphone and clipboard</legend>
        <p className="group__note">The camera and microphone are used by the recorder tools and the QR scanner. Recordings stay on this computer.</p>
        {PERMISSIONS.map(({ name, label, help }) => (
          <form.Field name={name} key={name}>
            {(field) => (
              <div className="row row--control">
                <div>
                  <label className="row__label" htmlFor={`permission-${name}`}>
                    {label}
                  </label>
                  {help ? (
                    <p id={`permission-${name}-help`} className="help">
                      {help}
                    </p>
                  ) : null}
                </div>
                <select
                  id={`permission-${name}`}
                  className="select"
                  value={field.state.value}
                  aria-describedby={help ? `permission-${name}-help` : undefined}
                  onChange={(e) => field.handleChange(e.target.value as PermissionChoice)}
                >
                  {PERMISSION_CHOICES.map(([value, text]) => (
                    <option key={value} value={value}>
                      {text}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </form.Field>
        ))}
      </fieldset>

      <fieldset className="group">
        <legend>Appearance</legend>
        <form.Field name="shellTheme">
          {(field) => (
            <label className="row row--control">
              <span className="row__label">Colour of the toolbar and this window</span>
              <select className="select" value={field.state.value} onChange={(e) => field.handleChange(e.target.value as ShellTheme)}>
                <option value="match-site">Same as the site</option>
                <option value="system">Same as {osName(shell.platform)}</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
          )}
        </form.Field>
        <div className="row">
          <div>
            <div className="row__label">Page zoom</div>
            <div className="row__value">{zoomHint(Math.round(settings.appearance.zoom * 100), shell.platform)}</div>
          </div>
        </div>
      </fieldset>

      <fieldset className="group">
        <legend>Keyboard</legend>
        <form.Field
          name="globalToggle"
          validators={{
            onChange: ({ value }) => shortcutError(value),
          }}
        >
          {(field) => (
            <div className="row row--control">
              <label className="row__label" htmlFor="global-toggle">
                Shortcut that shows or hides the app from anywhere
              </label>
              <div className="row__input">
                <input
                  id="global-toggle"
                  className="input"
                  type="text"
                  value={field.state.value}
                  placeholder="None"
                  spellCheck={false}
                  aria-invalid={field.state.meta.errors.length > 0}
                  aria-describedby="global-toggle-help"
                  onChange={(e) => field.handleChange(e.target.value)}
                  onBlur={() => {
                    field.handleBlur();
                    commitShortcut();
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    commitShortcut();
                  }}
                />
                <p id="global-toggle-help" className={field.state.meta.errors.length > 0 ? 'help help--bad' : 'help'}>
                  {field.state.meta.errors.length > 0 ? String(field.state.meta.errors[0]) : 'Saved when you leave the field or press Enter. Leave empty for no shortcut.'}
                </p>
              </div>
            </div>
          )}
        </form.Field>
      </fieldset>

      <fieldset className="group">
        <legend>Privacy</legend>
        <form.Field name="siteAnalytics">
          {(field) => (
            <label className="check">
              <input type="checkbox" checked={field.state.value} onChange={(e) => field.handleChange(e.target.checked)} />
              <span>
                Let the site count page views, as it does in a browser
                <small>The site loads a page-view counter from analytics.jellykit.site. Turning this off blocks it in this app.</small>
              </span>
            </label>
          )}
        </form.Field>
        <div className="row">
          <div>
            <div className="row__label">Data the site stored here</div>
            <div className="row__value">Favorites, recent files, saved projects and the theme choice.</div>
          </div>
          <div className="row__buttons">
            <button type="button" className="btn btn--small btn--danger" onClick={() => action.run(() => shell.invoke('site:clearData'))}>
              Erase site data
            </button>
          </div>
        </div>
      </fieldset>

      <fieldset className="group">
        <legend>Advanced</legend>
        <form.Field name="devTools">
          {(field) => (
            <label className="check">
              <input type="checkbox" checked={field.state.value} onChange={(e) => field.handleChange(e.target.checked)} />
              <span>Show developer tools in the View menu ({shortcutLabel('devTools', shell.platform)})</span>
            </label>
          )}
        </form.Field>
      </fieldset>
    </form>
  );
}
