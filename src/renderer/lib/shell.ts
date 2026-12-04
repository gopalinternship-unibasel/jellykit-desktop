import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type { ShellApi } from '../../shared/ipc';
import type { LibraryStatus } from '../../shared/types';
import { toolsMayHaveChanged } from './format';

declare global {
  interface Window {
    shell: ShellApi;
  }
}

/** The bridge to the main process, exposed by the preload. */
export const shell: ShellApi = window.shell;

// State lives in the main process. Each piece is a query that is read once and then kept
// current by the events the main process pushes (see bindEvents).
export const queries = {
  nav: () => queryOptions({ queryKey: ['nav'], queryFn: () => shell.invoke('nav:state'), staleTime: Infinity }),
  libraryStatus: () =>
    queryOptions({ queryKey: ['library', 'status'], queryFn: () => shell.invoke('library:status'), staleTime: Infinity }),
  tools: (refetchMs: number | false) =>
    queryOptions({
      queryKey: ['library', 'tools'],
      queryFn: () => shell.invoke('library:tools'),
      staleTime: 2000,
      refetchInterval: refetchMs,
    }),
  downloads: () => queryOptions({ queryKey: ['downloads'], queryFn: () => shell.invoke('downloads:list'), staleTime: 0 }),
  settings: () => queryOptions({ queryKey: ['settings'], queryFn: () => shell.invoke('settings:get'), staleTime: Infinity }),
  appInfo: () => queryOptions({ queryKey: ['app', 'info'], queryFn: () => shell.invoke('app:info'), staleTime: Infinity }),
  picker: (requestId: string) =>
    queryOptions({
      queryKey: ['picker', requestId],
      queryFn: () => shell.invoke('picker:request', requestId),
      staleTime: Infinity,
    }),
};

export function bindEvents(client: QueryClient): void {
  shell.on('nav:state', (state) => client.setQueryData(['nav'], state));
  shell.on('library:status', (status) => {
    const previous = client.getQueryData<LibraryStatus>(['library', 'status']);
    client.setQueryData(['library', 'status'], status);
    // The per-tool list changes when a download ends or the library is removed. While a
    // download runs, the file count grows with every push (up to five a second); the Library
    // page refetches the list every two seconds then, so those pushes are not followed here.
    if (!previous || toolsMayHaveChanged(previous, status)) {
      void client.invalidateQueries({ queryKey: ['library', 'tools'] });
    }
  });
  shell.on('downloads:changed', (records) => client.setQueryData(['downloads'], records));
  shell.on('settings:changed', (settings) => client.setQueryData(['settings'], settings));
}
