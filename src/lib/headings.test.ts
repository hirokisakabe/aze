import { describe, expect, it } from 'vitest';

import { extractHeadings, headingId } from './headings';

describe('extractHeadings', () => {
  it('extracts h1-h3 in document order with depth', () => {
    const md = ['# Title', 'text', '## Section', '### Sub', '#### Deep', '## Next'].join('\n\n');
    expect(extractHeadings(md)).toEqual([
      { id: 'heading-0', depth: 1, text: 'Title' },
      { id: 'heading-1', depth: 2, text: 'Section' },
      { id: 'heading-2', depth: 3, text: 'Sub' },
      // h4 is skipped but still consumes an index so ids stay aligned with the preview
      { id: 'heading-4', depth: 2, text: 'Next' },
    ]);
  });

  it('ignores # lines inside fenced code blocks', () => {
    const md = ['## Real', '```sh', '# not a heading', '```', '## Also real'].join('\n');
    expect(extractHeadings(md).map((h) => h.text)).toEqual(['Real', 'Also real']);
  });

  it('gives duplicate and Japanese headings distinct ids', () => {
    const md = ['## 概要', '## 概要', '## 背景 / モチベーション'].join('\n\n');
    expect(extractHeadings(md)).toEqual([
      { id: 'heading-0', depth: 2, text: '概要' },
      { id: 'heading-1', depth: 2, text: '概要' },
      { id: 'heading-2', depth: 2, text: '背景 / モチベーション' },
    ]);
  });

  it('uses plain text for headings with inline markup', () => {
    const md = '## Use `code` and **bold** [link](https://example.com) :tada:';
    expect(extractHeadings(md)[0].text).toBe('Use code and bold link 🎉');
  });

  it('supports setext headings', () => {
    expect(extractHeadings('Title\n=====\n\nSub\n---').map((h) => h.depth)).toEqual([1, 2]);
  });

  it('returns an empty list when there are no headings', () => {
    expect(extractHeadings('just text')).toEqual([]);
  });
});

describe('headingId', () => {
  it('is index based', () => {
    expect(headingId(3)).toBe('heading-3');
  });
});
