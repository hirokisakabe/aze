import { toString } from 'mdast-util-to-string';
import remarkGemoji from 'remark-gemoji';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

import type { Heading, Root } from 'mdast';

export interface TocHeading {
  id: string;
  depth: number;
  text: string;
}

// ids are assigned by the heading's position among *all* headings in the
// document (not by slugifying its text), so Japanese text and duplicate
// headings can never produce mismatched or colliding anchors. Both the
// rendered preview (via `remarkHeadingIds`) and the TOC (via
// `extractHeadings`) number headings by visiting the mdast in the same order.
export function headingId(index: number): string {
  return `heading-${index}`;
}

function eachHeading(tree: Root, fn: (node: Heading, index: number) => void) {
  let index = 0;
  visit(tree, 'heading', (node) => {
    fn(node, index);
    index += 1;
  });
}

/** remark plugin: attach `id="heading-N"` to every heading in the rendered output. */
export function remarkHeadingIds() {
  return (tree: Root) => {
    eachHeading(tree, (node, index) => {
      node.data = {
        ...node.data,
        hProperties: { ...node.data?.hProperties, id: headingId(index) },
      };
    });
  };
}

// Parse with the same block-level syntax as the preview (GFM) and the same
// text transform (gemoji) so the TOC labels match what the reader sees.
// Keep this in sync with `remarkPlugins` in `MarkdownPreview`: if the preview
// gains a plugin that adds/removes/reorders heading nodes, add it here too or
// the TOC ids will drift from the rendered heading ids.
const tocProcessor = unified().use(remarkParse).use(remarkGfm).use(remarkGemoji);

/**
 * Extract headings (up to `maxDepth`) from a Markdown body (frontmatter already
 * stripped). Headings inside code blocks are not headings in the AST, so they
 * are never picked up.
 */
export function extractHeadings(markdown: string, maxDepth = 3): TocHeading[] {
  const tree = tocProcessor.runSync(tocProcessor.parse(markdown)) as Root;
  const headings: TocHeading[] = [];
  eachHeading(tree, (node, index) => {
    if (node.depth > maxDepth) return;
    const text = toString(node).trim();
    if (!text) return;
    headings.push({ id: headingId(index), depth: node.depth, text });
  });
  return headings;
}
