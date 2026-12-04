import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { EVENT_CHANNELS, INVOKE_CHANNELS, type EventChannel, type InvokeChannel, type ShellApi } from '../shared/ipc';

// Runs only inside the shell's own pages (app://shell). It forwards the channels on the
// allow-lists and nothing else, so the pages never see ipcRenderer itself.
const invokes = new Set<string>(INVOKE_CHANNELS);
const events = new Set<string>(EVENT_CHANNELS);

const api: ShellApi = {
  invoke(channel: InvokeChannel, ...args: unknown[]) {
    if (!invokes.has(channel)) return Promise.reject(new Error(`Unknown channel: ${String(channel)}`));
    return ipcRenderer.invoke(channel, ...args);
  },
  on(channel: EventChannel, listener: (payload: never) => void) {
    if (!events.has(channel)) throw new Error(`Unknown channel: ${String(channel)}`);
    const handler = (_event: IpcRendererEvent, payload: unknown) => listener(payload as never);
    ipcRenderer.on(channel, handler);
    return () => {
      ipcRenderer.removeListener(channel, handler);
    };
  },
  platform: process.platform,
} as ShellApi;

if (location.protocol === 'app:' && location.host === 'shell') {
  contextBridge.exposeInMainWorld('shell', api);
}
