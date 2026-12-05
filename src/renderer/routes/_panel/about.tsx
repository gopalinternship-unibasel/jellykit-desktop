import { useQuery } from '@tanstack/react-query';
import { Link, createFileRoute } from '@tanstack/react-router';
import { RELEASES_URL } from '../../../shared/constants';
import { LoadError } from '../../components/Problems';
import { External } from '../../components/TextLinks';
import { systemLabel } from '../../lib/format';
import { queries, shell } from '../../lib/shell';

export const Route = createFileRoute('/_panel/about')({ component: AboutPage });

function AboutPage() {
  const query = useQuery(queries.appInfo());
  const info = query.data;
  if (!info) return query.isError ? <LoadError what="The details of this app" onRetry={() => void query.refetch()} /> : <p className="empty">Reading…</p>;
  const host = new URL(info.site.origin).host;

  return (
    <div className="page page--narrow">
      <section className="hero" aria-labelledby="about-title">
        <h1 id="about-title" className="hero__title">
          {info.name}
        </h1>
        <p className="hero__detail">
          The {info.site.name} tools as a desktop app. It keeps the tools on this computer so they work without a connection, and it saves and opens files the way a desktop app does.
        </p>
      </section>

      <section className="group" aria-labelledby="parts-title">
        <h2 id="parts-title" className="group__title">
          What is in it
        </h2>
        <p className="prose">
          The English offline copy comes from this repository’s releases on GitHub, and other languages and live updates come from {host}. The app around them adds the menus, the offline library, opening and saving files, and the question before a tool may use the camera, the microphone or the clipboard.
        </p>
        <p className="prose">
          Full credit for the tools goes to {info.site.name} ({host}) and Abhinav, the owner of the site. New versions of this desktop app are published on GitHub.
        </p>
        <div className="links">
          <Link to="/privacy" className="text-btn">
            Privacy
          </Link>
          <Link to="/contact" className="text-btn">
            Contact
          </Link>
          <External href={info.site.origin + '/'}>Open the tools in a browser</External>
          <External href={RELEASES_URL}>See the releases on GitHub</External>
        </div>
      </section>

      <section className="group" aria-labelledby="details-title">
        <h2 id="details-title" className="group__title">
          Details
        </h2>
        <dl className="facts facts--list">
          <div>
            <dt>Version</dt>
            <dd>{info.version}</dd>
          </div>
          <div>
            <dt>Electron</dt>
            <dd>{info.electron}</dd>
          </div>
          <div>
            <dt>Chromium</dt>
            <dd>{info.chrome}</dd>
          </div>
          <div>
            <dt>System</dt>
            <dd>{systemLabel(shell.platform, info.platform)}</dd>
          </div>
          <div>
            <dt>Data folder</dt>
            <dd className="facts__path">{info.userData}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
