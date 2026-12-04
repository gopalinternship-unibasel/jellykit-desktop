import { ExternalLink, FolderOpen } from 'lucide-react';
import { shell } from '../lib/shell';

/** A link that opens in the default browser. */
export function External({ href, children }: { href: string; children: string }) {
  return (
    <button type="button" className="text-btn" onClick={() => void shell.invoke('app:openExternal', href)}>
      {children}
      <ExternalLink size={13} aria-hidden />
    </button>
  );
}

/** Opens the folder that holds everything the app keeps. */
export function DataFolderButton() {
  return (
    <button type="button" className="text-btn" onClick={() => void shell.invoke('app:showDataFolder')}>
      Open the data folder
      <FolderOpen size={13} aria-hidden />
    </button>
  );
}
