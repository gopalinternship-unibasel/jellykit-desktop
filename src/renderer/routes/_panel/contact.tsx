import { useQuery } from '@tanstack/react-query';
import { Link, createFileRoute } from '@tanstack/react-router';
import { ISSUES_URL } from '../../../shared/constants';
import { LoadError } from '../../components/Problems';
import { DataFolderButton, External } from '../../components/TextLinks';
import { homeSymbolNote, shortenHome, systemLabel } from '../../lib/format';
import { queries, shell } from '../../lib/shell';

export const Route = createFileRoute('/_panel/contact')({ component: ContactPage });

function ContactPage() {
  const query = useQuery(queries.appInfo());
  const info = query.data;
  if (!info) return query.isError ? <LoadError what="The details of this app" onRetry={() => void query.refetch()} /> : <p className="empty">Reading…</p>;
  // The home folder written as %USERPROFILE% on Windows and ~ elsewhere; the note says which.
  const dataFolder = shortenHome(info.userData, shell.platform);

  return (
    <div className="page page--narrow">
      <section className="hero" aria-labelledby="contact-title">
        <h1 id="contact-title" className="hero__title">
          Contact
        </h1>
        <p className="hero__detail">Help with this desktop app: what to check first, how to report a problem and what to send along.</p>
      </section>

      {info.contact && (
        <section className="group" aria-labelledby="write-title">
          <h2 id="write-title" className="group__title">
            Write to us
          </h2>
          <p className="prose">Problems, requests for a tool and any other feedback are welcome.</p>
          <div className="links">
            <External href={info.contact.href}>{info.contact.label}</External>
          </div>
          {info.contact.href === ISSUES_URL && (
            <p className="prose">
              The link opens the app’s issue tracker on GitHub. It is public: everyone can read what you post there, so leave out private files and personal details such as your name, home address or passwords.
            </p>
          )}
        </section>
      )}

      <section className="group" aria-labelledby="first-title">
        <h2 id="first-title" className="group__title">
          Check these first
        </h2>
        <ul className="points">
          <li>
            <strong>A tool does not open without a connection.</strong> Open the Offline library and see whether the saved copy is complete.
          </li>
          <li>
            <strong>A tool cannot use the camera, the microphone or the clipboard.</strong> The choice for each is in Settings.
          </li>
          <li>
            <strong>A saved file cannot be found.</strong> Downloads lists every file with its folder.
          </li>
        </ul>
        <div className="links">
          <Link to="/library" className="text-btn">
            Offline library
          </Link>
          <Link to="/settings" className="text-btn">
            Settings
          </Link>
          <Link to="/downloads" className="text-btn">
            Downloads
          </Link>
        </div>
      </section>

      <section className="group" aria-labelledby="report-title">
        <h2 id="report-title" className="group__title">
          Reporting a problem
        </h2>
        <p className="prose">
          Say which tool it was, what you did, and what happened instead of what you expected. Please do not send private files: describe them, or use a harmless sample that shows the same problem.
        </p>
        <p className="prose">
          These details help.{dataFolder !== info.userData ? ` ${homeSymbolNote(shell.platform)}` : ''} Faults of the app are also
          written to the file errors.log in the data folder. It can contain folder names, so read it before you attach it.
        </p>
        <dl className="facts facts--list">
          <div>
            <dt>Version</dt>
            <dd>
              {info.name} {info.version}
            </dd>
          </div>
          <div>
            <dt>System</dt>
            <dd>{systemLabel(shell.platform, info.platform)}</dd>
          </div>
          <div>
            <dt>Data folder</dt>
            <dd className="facts__path">{dataFolder}</dd>
          </div>
        </dl>
        <div className="links">
          <DataFolderButton />
          <Link to="/privacy" className="text-btn">
            How your files are handled
          </Link>
        </div>
      </section>
    </div>
  );
}
