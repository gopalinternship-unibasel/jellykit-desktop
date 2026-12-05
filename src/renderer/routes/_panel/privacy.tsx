import { useQuery } from '@tanstack/react-query';
import { Link, createFileRoute } from '@tanstack/react-router';
import { LoadError } from '../../components/Problems';
import { DataFolderButton } from '../../components/TextLinks';
import { fileSourceName } from '../../lib/format';
import { queries, shell } from '../../lib/shell';

export const Route = createFileRoute('/_panel/privacy')({ component: PrivacyPage });

function PrivacyPage() {
  const query = useQuery(queries.appInfo());
  const info = query.data;
  if (!info) return query.isError ? <LoadError what="The details of this app" onRetry={() => void query.refetch()} /> : <p className="empty">Reading…</p>;
  const host = new URL(info.site.origin).host;

  return (
    <div className="page page--narrow">
      <section className="hero" aria-labelledby="privacy-title">
        <h1 id="privacy-title" className="hero__title">
          Privacy
        </h1>
        <p className="hero__detail">
          Your files stay on this computer. The tools work on them inside this app: nothing is uploaded to be processed, and there is no account.
        </p>
      </section>

      <section className="group" aria-labelledby="files-title">
        <h2 id="files-title" className="group__title">
          What happens to your files
        </h2>
        <p className="prose">
          A file you open, drop onto the window or send to the app from {fileSourceName(shell.platform)} is read into memory and worked on by the tool on screen. The result is written to your Downloads folder, or to the place you pick if you chose to be asked each time. Heavy work such as image filters, ZIP files and putting PDFs together runs in the background on this computer.
        </p>
      </section>

      <section className="group" aria-labelledby="network-title">
        <h2 id="network-title" className="group__title">
          What the network is used for
        </h2>
        <ul className="points">
          <li>
            <strong>Getting the tools.</strong> On first start, and whenever a newer version exists, the app downloads the English pages from this repository’s releases on GitHub (and other languages you ask for from {host}) and keeps them in the offline library. After that they work without a connection.
          </li>
          <li>
            <strong>Counting page views.</strong> The tools come with a page-view counter (analytics.{host}). By the tools’ own description it records the page address, the country and the kind of browser and device, without cookies. It never receives your files or anything you type into a tool. You can switch it off under Settings, Privacy.
          </li>
          <li>
            <strong>Tools that fetch something for you.</strong> A few tools, such as the HTTP client, contact the addresses you type into them.
          </li>
          <li>
            <strong>Links to websites.</strong> They open in your browser, not in this app.
          </li>
        </ul>
        <p className="prose">The app itself sends no usage data and no crash reports.</p>
      </section>

      <section className="group" aria-labelledby="kept-title">
        <h2 id="kept-title" className="group__title">
          What is kept on this computer
        </h2>
        <p className="prose">
          Everything is in one folder: <span className="facts__path">{info.userData}</span>
        </p>
        <ul className="points">
          <li>The offline library, which is the saved copy of the tools.</li>
          <li>The settings of the app, the list of files it saved and the position of its window.</li>
          <li>
            What the tools remember: favorites, recently used tools, recent files (name, size, type and a small thumbnail), copies of recent files if you switched that on, preferences, and projects you saved.
          </li>
          <li>A log of faults of the app (errors.log).</li>
        </ul>
        <div className="links">
          <DataFolderButton />
        </div>
      </section>

      <section className="group" aria-labelledby="devices-title">
        <h2 id="devices-title" className="group__title">
          Camera, microphone, clipboard and screen
        </h2>
        <p className="prose">
          A tool can use the camera or the microphone, or read the clipboard, only after you allowed it. Recording the screen always goes through a list of screens and windows that you pick from. Your location, notifications and connected devices are refused.
        </p>
        <div className="links">
          <Link to="/settings" className="text-btn">
            App settings
          </Link>
        </div>
      </section>

      <section className="group" aria-labelledby="erase-title">
        <h2 id="erase-title" className="group__title">
          Removing your data
        </h2>
        <ul className="points">
          <li>
            <strong>What the tools remember:</strong> the tools’ own settings page, “Erase all local data”.
          </li>
          <li>
            <strong>The saved copy of the tools:</strong> Offline library, “Remove the saved copy”.
          </li>
          <li>
            <strong>Everything:</strong> close the app and delete the data folder. Uninstalling the app leaves that folder in place.
          </li>
        </ul>
        <div className="links">
          <button type="button" className="text-btn" onClick={() => void shell.invoke('nav:go', '/settings/')}>
            Open the tools’ settings
          </button>
          <Link to="/library" className="text-btn">
            Offline library
          </Link>
        </div>
      </section>
    </div>
  );
}
