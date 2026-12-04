import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_equalsString,
  filterFn_includesString,
  globalFilteringFeature,
  rowSortingFeature,
  sortFn_basic,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnFiltersState,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import type { ToolRow } from '../../shared/types';
import { formatCount } from '../lib/format';

const features = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  filterFns: { includesString: filterFn_includesString, equalsString: filterFn_equalsString },
  sortFns: { text: sortFn_text, basic: sortFn_basic },
});

const helper = createColumnHelper<typeof features, ToolRow>();

const columns = helper.columns([
  helper.accessor('name', {
    header: 'Tool',
    sortFn: 'text',
    cell: (ctx) => (
      <>
        <span className="tool__name">{ctx.row.original.name}</span>
        <span className="tool__about">{ctx.row.original.description}</span>
      </>
    ),
  }),
  helper.accessor('description', { header: 'Description', enableSorting: false }),
  helper.accessor('category', {
    header: 'Category',
    sortFn: 'text',
    filterFn: 'equalsString',
    enableGlobalFilter: false,
    cell: (ctx) => ctx.row.original.categoryName,
  }),
  helper.accessor((row) => (row.offline ? 1 : 0), {
    id: 'offline',
    header: 'Saved',
    sortFn: 'basic',
    enableGlobalFilter: false,
    cell: (ctx) => (
      <span className="saved">
        <span className={`cell ${ctx.row.original.offline ? 'cell--saved' : 'cell--none'}`} aria-hidden />
        {ctx.row.original.offline ? 'Yes' : 'No'}
      </span>
    ),
  }),
]);

/** The description is searched but shown inside the Tool column. */
const HIDDEN = new Set(['description']);

interface Props {
  tools: ToolRow[];
  onOpen: (path: string) => void;
}

// Memoised: the Library page re-renders on every status push during a download, and the
// list keeps its identity between refetches when nothing in it changed.
export const ToolsTable = memo(function ToolsTable({ tools, onOpen }: Props) {
  const [globalFilter, setGlobalFilter] = useState('');
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [sorting, setSorting] = useState<SortingState>([]);

  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const t of tools) if (!seen.has(t.category)) seen.set(t.category, t.categoryName);
    return [...seen.entries()];
  }, [tools]);

  const table = useTable({
    features,
    columns,
    data: tools,
    state: { globalFilter, columnFilters, sorting },
    onGlobalFilterChange: setGlobalFilter,
    onColumnFiltersChange: setColumnFilters,
    onSortingChange: setSorting,
    globalFilterFn: 'includesString',
    getRowId: (row) => row.id,
  });

  const category = (columnFilters.find((f) => f.id === 'category')?.value as string | undefined) ?? '';
  const rows = table.getRowModel().rows;

  return (
    <div className="tools">
      <div className="tools__filters">
        <label className="field field--search">
          <Search size={15} aria-hidden />
          <input
            type="search"
            value={globalFilter}
            placeholder="Find a tool by name or what it does"
            aria-label="Find a tool"
            spellCheck={false}
            onChange={(e) => setGlobalFilter(e.target.value)}
          />
        </label>
        <select
          className="select"
          aria-label="Category"
          value={category}
          onChange={(e) => setColumnFilters(e.target.value ? [{ id: 'category', value: e.target.value }] : [])}
        >
          <option value="">All categories</option>
          {categories.map(([slug, name]) => (
            <option key={slug} value={slug}>
              {name}
            </option>
          ))}
        </select>
        <span className="tools__count" aria-live="polite">
          {rows.length === tools.length ? `${formatCount(tools.length)} tools` : `${formatCount(rows.length)} of ${formatCount(tools.length)} tools`}
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="empty">No tool matches. Try a shorter word, or choose “All categories”.</p>
      ) : (
        <table className="table table--tools">
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers
                  .filter((h) => !HIDDEN.has(h.column.id))
                  .map((header) => {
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
                  <span className="visually-hidden">Open</span>
                </th>
              </tr>
            ))}
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                {row
                  .getAllCells()
                  .filter((c) => !HIDDEN.has(c.column.id))
                  .map((cell) => (
                    <td key={cell.id} className={`col-${cell.column.id}`}>
                      <table.FlexRender cell={cell} />
                    </td>
                  ))}
                <td className="col-action">
                  <button type="button" className="btn btn--small" onClick={() => onOpen(row.original.path)} aria-label={`Open ${row.original.name}`}>
                    Open
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
});
