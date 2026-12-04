import { useQuery } from '@tanstack/react-query';
import { Link, Outlet, createFileRoute, useLocation, useNavigate } from '@tanstack/react-router';
import { Download, HardDriveDownload, Info, LifeBuoy, Settings2, ShieldCheck } from 'lucide-react';
import { useEffect } from 'react';
import { queries, shell } from '../lib/shell';

export const Route = createFileRoute('/_panel')({ component: PanelLayout });

const DESTINATIONS = [
  { to: '/library', label: 'Offline library', icon: HardDriveDownload },
  { to: '/downloads', label: 'Downloads', icon: Download },
  { to: '/settings', label: 'Settings', icon: Settings2 },
  { to: '/privacy', label: 'Privacy', icon: ShieldCheck },
  { to: '/contact', label: 'Contact', icon: LifeBuoy },
  { to: '/about', label: 'About', icon: Info },
] as const;

function PanelLayout() {
  const navigate = useNavigate();
  const status = useQuery(queries.libraryStatus()).data;

  // The main process reuses this window when another section is asked for.
  useEffect(() => shell.on('panel:route', (route) => void navigate({ to: `/${route}` })), [navigate]);

  const pathname = useLocation({ select: (l) => l.pathname });
  useEffect(() => {
    const here = DESTINATIONS.find((d) => d.to === pathname);
    document.title = here ? `${here.label} - Jellykit Desktop` : 'Jellykit Desktop';
  }, [pathname]);

  const connection = !status ? '' : status.workOffline ? 'Working offline' : status.online ? 'Connected' : 'No connection';

  return (
    <div className="panel">
      <nav className="rail" aria-label="Sections">
        <div className="rail__name">Jellykit Desktop</div>
        <ul className="rail__list">
          {DESTINATIONS.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link to={to} className="rail__link" activeProps={{ 'aria-current': 'page' }}>
                <Icon size={16} aria-hidden />
                <span>{label}</span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="rail__foot">{connection}</div>
      </nav>
      <main className="panel__main">
        <Outlet />
      </main>
    </div>
  );
}
