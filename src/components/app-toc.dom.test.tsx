import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { db } from '../repository/db';
import { resetStateBeforeEach } from '../test-support/app-test-helpers';

import App from './app';

resetStateBeforeEach();

const scrollIntoView = vi.fn();
const originalScrollIntoView = Element.prototype.scrollIntoView;

beforeEach(() => {
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

async function putNote(body: string) {
  await db.notes.put({ path: 'toc.md', body, created: '2024-01-01', updated: '2024-01-01' });
}

describe('目次 (TOC)', () => {
  it('h1〜h3 の見出しを出現順に表示し、h4 やコードブロック内の # や frontmatter は含めない', async () => {
    await putNote(
      [
        '---',
        'title: Front',
        '---',
        '# Title',
        '## 概要',
        '```sh',
        '# not a heading',
        '```',
        '### 詳細',
        '#### Deep',
        '## 概要',
      ].join('\n')
    );
    render(<App />);

    const toc = await screen.findByRole('navigation', { name: '目次' });
    const links = within(toc).getAllByRole('link');
    expect(links.map((a) => a.textContent)).toEqual(['Title', '概要', '詳細', '概要']);
    // 同名の見出しも別々の見出しを指す
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '#heading-0',
      '#heading-1',
      '#heading-2',
      '#heading-4',
    ]);
  });

  it('目次の項目をクリックすると対応する見出しへスクロールする', async () => {
    await putNote(['## 概要', 'a', '## 概要', 'b', '## 背景'].join('\n\n'));
    render(<App />);

    const toc = await screen.findByRole('navigation', { name: '目次' });
    const target = within(toc).getAllByRole('link', { name: '概要' })[1];
    // サイドバーの Reveal による呼び出しを除外する
    scrollIntoView.mockClear();
    await userEvent.click(target);

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    const scrolled = scrollIntoView.mock.contexts[0] as HTMLElement;
    expect(scrolled.id).toBe('heading-1');
    expect(scrolled.tagName).toBe('H2');
    expect(scrolled.textContent).toBe('概要');
    // URL hash は更新しない
    expect(window.location.hash).toBe('');
  });

  it('見出しが 2 個未満のノートでは目次を表示しない', async () => {
    await putNote('# Only one\n\nBody text.');
    render(<App />);

    await screen.findByText('Body text.');
    expect(screen.queryByRole('navigation', { name: '目次' })).toBeNull();
  });

  it('編集モードでは目次を表示しない', async () => {
    await putNote('## A\n\n## B');
    render(<App />);

    await screen.findByRole('navigation', { name: '目次' });
    await userEvent.click(screen.getByTitle('編集 (E)'));
    expect(screen.queryByRole('navigation', { name: '目次' })).toBeNull();
  });
});
