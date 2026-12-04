import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { createColumnHelper, createSortedRowModel, rowSortingFeature, sortFn_basic, sortFn_text, tableFeatures, useTable, type SortingState } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useState } from 'react';
import type { DownloadRecord } from '../../../shared/types';
import { showInFolderLabel } from '../../../shared/platform';
import { ActionError, LoadError } from '../../components/Problems';
import { downloadNote, formatBytes, formatWhen, showInFolderAria } from '../../lib/format';
import { queries, shell } from '../../lib/shell';
import { useAction } from '../../lib/use-action';

export const Route = createFileRoute('/_panel/downloads')({ component: DownloadsPage });

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { text: sortFn_text, basic: sortFn_basic },
});
const helper = createColumnHelper<typeof features, DownloadRecord>();

const toolName = (sourcePath: string): string => {
  const id = /^\/tools\/([^/]+)\/$/.exec(sourcePath)?.[1];
  if (!id) return sourcePath === '/' ? 'Home' : sourcePath;
  return id.replace(/-/g, ' ');
};

const columns = helper.columns([
  helper.accessor('filename', {
    header: 'File',
    sortFn: 'text',
    cell: (ctx) => {
      const note = downloadNote(ctx.row.original);
      return (
        <>
          <span className="tool__name">{ctx.row.original.filename}</span>
          <span className="tool__about">{note ?? ctx.row.original.path}</span>
        </>
      );
    },
  }),
  helper.accessor('bytes', {
    header: 'Size',
    sortFn: 'basic',
    cell: (ctx) => formatBytes(ctx.row.original.bytes || ctx.row.original.receivedBytes),
  }),
  // Sorted by the same time the cell shows: when the file was finished, or started if it is not.
  helper.accessor((record) => record.finishedAt ?? record.startedAt, {
    id: 'savedAt',
    header: 'Saved',
    sortFn: 'basic',
    cell: (ctx) => formatWhen(ctx.row.original.finishedAt ?? ctx.row.original.startedAt),
  }),
  helper.accessor('sourcePath', {
    header: 'Made with',
    sortFn: 'text',
    cell: (ctx) => (
      <button type="button" className="text-btn text-btn--plain" onClick={() => void shell.invoke('nav:go', ctx.row.original.sourcePath)}>
        {toolName(ctx.row.original.sourcePath)}
      </button>
    ),
  }),
]);

const EMPTY: DownloadRecord[] = [];

function DownloadsPage() {
  const downloads = useQuery(queries.downloads());
  const settings = useQuery(queries.settings()).data;
  const action = useAction();
  const { run } = action;
  const [sorting, setSorting] = useState<SortingState>([{ id: 'savedAt', desc: true }]);
  const data = downloads.data ?? EMPTY;

  // Open and Show report false when the file is gone or the system could not open it.
  const openOrShow = (channel: 'downloads:open' | 'downloads:show', record: DownloadRecord) =>
    run(async () => {
      if (!(await shell.invoke(channel, record.id))) throw new Error(
          channel === 'downloads:open'
            ? `${record.filename} could not be opened. It may have been moved or deleted, or no program is set up to open this kind of file.`
            : `${record.filename} could not be shown. It may have been moved or deleted.`,
        );
    });

  const table = useTable({
    features,
    columns,
    data,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId: (row) => row.id,
  });

  return (
    <div className="page">
      <section className="hero" aria-labelledby="downloads-title">
        <h1 id="downloads-title" className="hero__title">
          Downloads
        </h1>
        <p className="hero__detail">
          Files you export from a tool are saved {settings?.downloads.askEachTime ? 'where you choose each time' : 'to your downloads folder'} and listed here. They are made on this computer; nothing is uploaded.
        </p>
        <div className="hero__actions">
          <button type="button" className="btn" onClick={() => run(() => shell.invoke('downloads:openFolder'))}>
            Open the downloads folder
          </button>
          {data.length > 0 ? (
            <button type="button" className="btn" onClick={() => run(() => shell.invoke('downloads:clear'))}>
              Clear this list
            </button>
          ) : null}
        </div>
        <ActionError error={action.error} onDismiss={action.dismiss} />
      </section>

      {downloads.isError && !downloads.data ? (
        <LoadError what="The list of downloads" onRetry={() => void downloads.refetch()} />
      ) : downloads.isPending ? (
        <p className="empty">Reading the list of downloads…</p>
      ) : data.length === 0 ? (
        <p className="empty">Nothing has been saved yet. Export a result from any tool and it appears here.</p>
      ) : (
        <table className="table table--downloads">
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <th key={header.id} scope="col" className={`col-${header.column.id}`} aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}>
                      <button type="button" className="sort-btn" onClick={header.column.getToggleSortingHandler()}>
                        <table.FlexRender header={header} />
                        {sorted === 'asc' ? <ArrowUp size={13} aria-hidden /> : sorted === 'desc' ? <ArrowDown size={13} aria-hidden /> : <ArrowUpDown size={13} aria-hidden className="sort-btn__idle" />}
                      </button>
                    </th>
                  );
                })}
                <th scope="col" className="col-action">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => {
              const record = row.original;
              const usable = record.state === 'completed' && record.exists !== false;
              return (
                <tr key={row.id}>
                  {row.getAllCells().map((cell) => (
                    <td key={cell.id} className={`col-${cell.column.id}`}>
                      <table.FlexRender cell={cell} />
                    </td>
                  ))}
                  <td className="col-action">
                    <div className="row-actions">
                      <button type="button" className="btn btn--small" disabled={!usable} onClick={() => openOrShow('downloads:open', record)} aria-label={`Open ${record.filename}`}>
                        Open
                      </button>
                      <button type="button" className="btn btn--small" disabled={!usable} onClick={() => openOrShow('downloads:show', record)} aria-label={showInFolderAria(record.filename, shell.platform)}>
                        {showInFolderLabel(shell.platform)}
                      </button>
                      <button type="button" className="btn btn--small" onClick={() => run(() => shell.invoke('downloads:remove', record.id))} aria-label={`Remove ${record.filename} from the list`}>
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
