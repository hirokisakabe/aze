import type { TocHeading } from '../lib/headings';

/** Notes with fewer headings than this don't get a TOC. */
export const MIN_TOC_HEADINGS = 2;

interface TableOfContentsProps {
  headings: TocHeading[];
}

export function TableOfContents({ headings }: TableOfContentsProps) {
  if (headings.length < MIN_TOC_HEADINGS) return null;
  const minDepth = Math.min(...headings.map((h) => h.depth));

  return (
    <nav className="toc" aria-label="目次">
      <div className="toc-title">目次</div>
      <ul className="toc-list">
        {headings.map((h) => (
          <li
            key={h.id}
            className="toc-item"
            style={{ paddingLeft: `${(h.depth - minDepth) * 12}px` }}
          >
            <a
              className="toc-link"
              href={`#${h.id}`}
              onClick={(e) => {
                // Scroll the reader instead of touching the URL hash; the scroll
                // container is `.main`, which scrollIntoView handles for us.
                e.preventDefault();
                document.getElementById(h.id)?.scrollIntoView({ block: 'start' });
              }}
            >
              {h.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
