import { useQuery } from '@tanstack/react-query';
import { Outlet, createRootRoute } from '@tanstack/react-router';
import { useEffect } from 'react';
import { queries } from '../lib/shell';

export const Route = createRootRoute({ component: Root });

function Root() {
  const nav = useQuery(queries.nav());
  const theme = nav.data?.theme;

  // The shell follows the theme the main process decided on (by default the site's own).
  // Until that is known, the theme main.tsx set before the first render stays.
  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
  }, [theme]);

  return <Outlet />;
}
