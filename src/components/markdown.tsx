import { Children, createContext, isValidElement, useContext } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGemoji from 'remark-gemoji';
import remarkGfm from 'remark-gfm';

import { parseFrontmatter } from '../lib/frontmatter';
import { remarkHeadingIds } from '../lib/headings';
import { assetIdFromMarkdownUrl } from '../repository/assets';

import { MermaidDiagram } from './mermaid-diagram';

import type { FrontmatterEntry } from '../lib/frontmatter';
import type { MarkdownNoteLinkResolution } from '../lib/markdown-links';
import type { ReactElement, ReactNode } from 'react';
import type { Components } from 'react-markdown';

const InsidePreContext = createContext(false);

function FrontmatterPanel({ entries }: { entries: FrontmatterEntry[] }) {
  return (
    <dl className="md-frontmatter">
      {entries.map(({ key, value }) => (
        <div className="fm-row" key={key}>
          <dt className="fm-key">{key}</dt>
          <dd className="fm-value">
            {Array.isArray(value) ? (
              <ul className="fm-list">
                {value.map((item, idx) => (
                  <li className="fm-item" key={idx}>
                    {item}
                  </li>
                ))}
              </ul>
            ) : (
              value
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

// react-markdown は fenced code を `<pre><code class="language-xxx">` として渡し、
// 本文末尾に改行を1つ付ける。`mermaid` ブロックならその本文を返す。
function mermaidSource(children: ReactNode): string | null {
  const childArray = Children.toArray(children);
  if (childArray.length !== 1) return null;
  const child = childArray[0];
  if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) return null;
  const classNames = child.props.className?.split(/\s+/) ?? [];
  if (!classNames.includes('language-mermaid')) return null;
  const text = Children.toArray(child.props.children)
    .filter((node) => typeof node === 'string')
    .join('');
  return text.replace(/\n$/, '');
}

function Pre({ children }: { children?: ReactNode }) {
  const mermaid = mermaidSource(children);
  if (mermaid !== null) {
    return <MermaidDiagram source={mermaid} />;
  }
  return (
    <InsidePreContext.Provider value={true}>
      <pre className="md-pre">{children}</pre>
    </InsidePreContext.Provider>
  );
}

function Code({ children, className }: { children?: ReactNode; className?: string }) {
  const insidePre = useContext(InsidePreContext);
  if (insidePre) {
    return <code className={className}>{children}</code>;
  }
  return <code className="md-code">{children}</code>;
}

function Li({ children, className }: { children?: ReactNode; className?: string }) {
  if (className?.includes('task-list-item')) {
    const childArray = Children.toArray(children);
    const checkbox = childArray.find((child) => isValidElement(child) && child.type === 'input') as
      | ReactElement<{ checked?: boolean }>
      | undefined;
    const done = checkbox?.props?.checked ?? false;
    const textChildren = childArray.filter(
      (child) => !(isValidElement(child) && child.type === 'input')
    );
    return (
      <li className={`md-li md-task${done ? ' is-done' : ''}`}>
        <span className="md-check" aria-hidden="true">
          {done ? '✓' : ''}
        </span>
        <span className="md-task-text">{textChildren}</span>
      </li>
    );
  }
  return <li className="md-li">{children}</li>;
}

function isExternalUrl(href?: string) {
  if (!href) return false;
  if (href.startsWith('//')) return true;

  try {
    const url = new URL(href);
    return !['javascript:', 'vbscript:', 'data:'].includes(url.protocol);
  } catch {
    return false;
  }
}

function transformMarkdownUrl(value: string) {
  if (assetIdFromMarkdownUrl(value)) return value;
  return defaultUrlTransform(value);
}

interface MarkdownPreviewProps {
  content: string;
  resolveAssetUrl?: (id: string) => string | undefined;
  resolveImageUrl?: (src: string) => string | undefined;
  resolveNoteLink?: (href: string) => MarkdownNoteLinkResolution | null;
  onOpenNoteLink?: (path: string) => void;
}

export function MarkdownPreview({
  content,
  resolveAssetUrl,
  resolveImageUrl,
  resolveNoteLink,
  onOpenNoteLink,
}: MarkdownPreviewProps) {
  const { body, entries } = parseFrontmatter(content);
  const components: Components = {
    h1: ({ children, id }) => (
      <h1 id={id} className="md-h md-h1">
        {children}
      </h1>
    ),
    h2: ({ children, id }) => (
      <h2 id={id} className="md-h md-h2">
        {children}
      </h2>
    ),
    h3: ({ children, id }) => (
      <h3 id={id} className="md-h md-h3">
        {children}
      </h3>
    ),
    h4: ({ children, id }) => (
      <h4 id={id} className="md-h md-h4">
        {children}
      </h4>
    ),
    p: ({ children }) => <p className="md-p">{children}</p>,
    ul: ({ children, className }) => (
      <ul className={`md-list${className?.includes('contains-task-list') ? ' md-tasklist' : ''}`}>
        {children}
      </ul>
    ),
    ol: ({ children }) => <ol className="md-list">{children}</ol>,
    li: Li,
    blockquote: ({ children }) => <blockquote className="md-quote">{children}</blockquote>,
    pre: Pre,
    code: Code,
    hr: () => <hr className="md-hr" />,
    a: ({ children, href }) => {
      const external = isExternalUrl(href);
      const noteLink = !external && href ? resolveNoteLink?.(href) : null;
      const missing = noteLink?.status === 'missing';
      return (
        <a
          className={`md-link${missing ? ' md-link-missing' : ''}`}
          href={href}
          target={external ? '_blank' : undefined}
          rel={external ? 'noreferrer' : undefined}
          aria-invalid={missing ? 'true' : undefined}
          data-note-path={noteLink?.path}
          data-note-link-state={noteLink?.status}
          onClick={
            external
              ? undefined
              : (e) => {
                  e.preventDefault();
                  if (noteLink?.status === 'resolved') {
                    onOpenNoteLink?.(noteLink.path);
                  }
                }
          }
        >
          {children}
        </a>
      );
    },
    img: ({ alt, src, title }) => {
      const assetId = assetIdFromMarkdownUrl(src);
      const resolvedSrc = assetId
        ? resolveAssetUrl?.(assetId)
        : resolveImageUrl?.(src ?? '') || src;
      return (
        <img
          className="md-img"
          src={resolvedSrc}
          alt={alt ?? ''}
          title={title}
          loading="lazy"
          data-asset-id={assetId ?? undefined}
        />
      );
    },
  };

  return (
    <>
      {entries.length > 0 && <FrontmatterPanel entries={entries} />}
      <ReactMarkdown
        // Plugins that affect heading structure must also be applied in
        // `extractHeadings` (src/lib/headings.ts) so TOC ids stay aligned.
        remarkPlugins={[remarkGfm, remarkBreaks, remarkGemoji, remarkHeadingIds]}
        components={components}
        urlTransform={transformMarkdownUrl}
      >
        {body}
      </ReactMarkdown>
    </>
  );
}
