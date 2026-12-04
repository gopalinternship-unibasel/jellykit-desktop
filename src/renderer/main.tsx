import '@fontsource-variable/schibsted-grotesk/wght.css';
import './styles/app.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createHashHistory, createRouter } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { bindEvents } from './lib/shell';
import { routeTree } from './routeTree.gen';

// The main process loads every shell page with ?theme=light or ?theme=dark, so the first
// frame already has the right colours. Without it (an older main process) Windows' own
// setting is the guess until the theme arrives from the main process (see __root.tsx).
const themeParam = new URLSearchParams(window.location.search).get('theme');
document.documentElement.dataset.theme =
  themeParam === 'light' || themeParam === 'dark' ? themeParam : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
if (themeParam !== null) {
  // The hash history appends the real query string to the route in the hash, where it would
  // end up inside the picker's request id ("#/picker?request=…"). It has done its job, so it
  // is taken out of the address before the router reads it.
  const url = new URL(window.location.href);
  url.searchParams.delete('theme');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
});
bindEvents(queryClient);

// The interface is served from app://shell/index.html, so routes live in the hash.
const router = createRouter({ routeTree, history: createHashHistory(), defaultPreload: false });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
