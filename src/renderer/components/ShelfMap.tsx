import { memo, useMemo } from 'react';
import type { ToolRow } from '../../shared/types';

interface Props {
  tools: ToolRow[];
  /** Site path of the file being downloaded right now, when it is a tool page. */
  currentPath: string | null;
  onOpen: (path: string) => void;
}

interface Shelf {
  slug: string;
  name: string;
  tools: ToolRow[];
  saved: number;
}

/**
 * One square per tool, a row per category: filled when the tool is saved on this computer.
 * It is a picture of the library's state. The table below lists the same tools for keyboard
 * and screen-reader use, so the squares stay out of the tab order.
 */
export const ShelfMap = memo(function ShelfMap({ tools, currentPath, onOpen }: Props) {
  const shelves = useMemo(() => {
    const bySlug = new Map<string, Shelf>();
    for (const tool of tools) {
      let shelf = bySlug.get(tool.category);
      if (!shelf) {
        shelf = { slug: tool.category, name: tool.categoryName, tools: [], saved: 0 };
        bySlug.set(tool.category, shelf);
      }
      shelf.tools.push(tool);
      if (tool.offline) shelf.saved++;
    }
    return [...bySlug.values()];
  }, [tools]);

  return (
    <div className="shelves">
      {shelves.map((shelf) => (
        <div className="shelf" key={shelf.slug}>
          <div className="shelf__name">{shelf.name}</div>
          <div className="shelf__count">
            {shelf.saved === shelf.tools.length ? shelf.tools.length : `${shelf.saved} of ${shelf.tools.length}`}
          </div>
          <div className="shelf__cells" aria-hidden>
            {shelf.tools.map((tool) => (
              <button
                type="button"
                key={tool.id}
                tabIndex={-1}
                className={`cell cell--map ${tool.path === currentPath ? 'cell--live' : tool.offline ? 'cell--saved' : 'cell--none'}`}
                title={`${tool.name}${tool.offline ? '' : ' (not saved yet)'}`}
                onClick={() => onOpen(tool.path)}
              />
            ))}
          </div>
        </div>
      ))}
      <ul className="legend">
        <li>
          <span className="cell cell--saved" aria-hidden /> Saved on this computer
        </li>
        <li>
          <span className="cell cell--none" aria-hidden /> Not saved yet
        </li>
        <li>
          <span className="cell cell--live" aria-hidden /> Being saved now
        </li>
      </ul>
    </div>
  );
});
