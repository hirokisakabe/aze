import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

import { db } from '../repository/db';
import {
  NOTE_A,
  NOTE_B,
  resetStateBeforeEach,
  sidebarText,
  findSidebarText,
} from '../test-support/app-test-helpers';

import App from './app';

import type { Note } from '../lib/data';

resetStateBeforeEach();

const NESTED: Note = {
  path: 'design/deep/api-spec.md',
  body: '# API Spec\n\nSpec body.',
  created: '2024-01-01',
  updated: '2024-01-01',
};

let scrollIntoView: ReturnType<typeof vi.fn>;

beforeEach(() => {
  scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView as unknown as Element['scrollIntoView'];
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
});

function quickOpenInput() {
  return within(screen.getByRole('dialog', { name: 'クイックオープン' })).getByRole('combobox');
}

async function renderApp(notes: Note[] = [NOTE_A, NOTE_B, NESTED]) {
  await db.notes.bulkPut(notes);
  render(<App />);
  await findSidebarText('Note A');
  await userEvent.click(sidebarText('Note A'));
  await screen.findByText('Content of note A.');
}

describe('クイックオープンのショートカット', () => {
  it('Ctrl+K で開き、入力欄にフォーカスする (macOS 以外)', async () => {
    await renderApp();
    await userEvent.keyboard('{Control>}k{/Control}');
    expect(document.activeElement).toBe(quickOpenInput());
  });

  it('macOS では Cmd+K で開き、Ctrl+K では開かない', async () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    await renderApp();

    await userEvent.keyboard('{Control>}k{/Control}');
    expect(screen.queryByRole('dialog', { name: 'クイックオープン' })).toBeNull();

    await userEvent.keyboard('{Meta>}k{/Meta}');
    expect(document.activeElement).toBe(quickOpenInput());
  });

  it('view モードでは / でも開ける', async () => {
    await renderApp();
    await userEvent.keyboard('/');
    expect(document.activeElement).toBe(quickOpenInput());
    // `/` は入力欄に入らない
    expect((quickOpenInput() as HTMLInputElement).value).toBe('');
  });

  it('edit モードでは Ctrl+K で開け、/ はテキストとして入力される', async () => {
    await renderApp();
    await userEvent.click(screen.getByTitle('編集 (E)'));
    const textarea = screen.getByRole('textbox');

    await userEvent.type(textarea, '/');
    expect(screen.queryByRole('dialog', { name: 'クイックオープン' })).toBeNull();
    expect((textarea as HTMLTextAreaElement).value.endsWith('/')).toBe(true);

    await userEvent.keyboard('{Control>}k{/Control}');
    expect(document.activeElement).toBe(quickOpenInput());
  });

  it('Esc で閉じてもノートは移動せず、edit モードも維持する', async () => {
    await renderApp();
    await userEvent.click(screen.getByTitle('編集 (E)'));
    await userEvent.type(screen.getByRole('textbox'), ' draft');
    await userEvent.keyboard('{Control>}k{/Control}');
    await userEvent.type(quickOpenInput(), 'note b');

    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('dialog', { name: 'クイックオープン' })).toBeNull();
    // edit モードの Esc (編集の取り消し) は発火せず、Note A の draft が残る
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement;
    expect(document.activeElement).toBe(textarea);
    expect(textarea.value).toBe('# Note A\n\nContent of note A. draft');
  });

  it('ダイアログ外のクリックで、ノートを移動せずに閉じる', async () => {
    await renderApp();
    await userEvent.keyboard('/');
    await userEvent.click(document.querySelector('.dialog-scrim')!);
    expect(screen.queryByRole('dialog', { name: 'クイックオープン' })).toBeNull();
    expect(screen.getByText('Content of note A.')).not.toBeNull();
  });
});

describe('クイックオープンでノートへジャンプする', () => {
  it('検索して Enter で開き、ダイアログを閉じる', async () => {
    await renderApp();
    await userEvent.keyboard('/');
    await userEvent.type(quickOpenInput(), 'dsgn/api{Enter}');

    await screen.findByText('Spec body.');
    expect(screen.queryByRole('dialog', { name: 'クイックオープン' })).toBeNull();
  });

  it('入力が空のときは最近開いたノートを新しい順に表示する (現在のノートは除く)', async () => {
    await renderApp();
    await userEvent.click(sidebarText('Note B'));
    await screen.findByText('Content of note B.');
    await userEvent.click(sidebarText('Note A'));
    await screen.findByText('Content of note A.');

    await userEvent.keyboard('/');
    const options = within(screen.getByRole('listbox')).getAllByRole('option');
    // 起動時に最初のノート (API Spec) が開かれるため、それが最も古い履歴になる
    expect(options.map((o) => o.textContent)).toEqual([
      'Note Bnote-b.md',
      'API Specdesign/deep/api-spec.md',
    ]);

    await userEvent.keyboard('{Enter}');
    await screen.findByText('Content of note B.');
  });

  it('edit モードで未保存の変更があるときは保存してから移動する', async () => {
    await renderApp();
    await userEvent.click(screen.getByTitle('編集 (E)'));
    const textarea = screen.getByRole('textbox');
    await userEvent.clear(textarea);
    await userEvent.type(textarea, '# Note A\n\nEdited via quick open.');

    await userEvent.keyboard('{Control>}k{/Control}');
    await userEvent.type(quickOpenInput(), 'note b{Enter}');

    await screen.findByText('Content of note B.');
    expect(screen.queryByRole('textbox')).toBeNull();
    const saved = await db.notes.get('note-a.md');
    expect(saved?.body).toBe('# Note A\n\nEdited via quick open.');
  });

  it('開いているノートを選んだときは edit 中の draft を破棄せずに閉じる', async () => {
    await renderApp();
    await userEvent.click(screen.getByTitle('編集 (E)'));
    const textarea = screen.getByRole('textbox');
    await userEvent.type(textarea, ' draft');

    await userEvent.keyboard('{Control>}k{/Control}');
    await userEvent.type(quickOpenInput(), 'note a{Enter}');

    expect(screen.queryByRole('dialog', { name: 'クイックオープン' })).toBeNull();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(
      '# Note A\n\nContent of note A. draft'
    );
  });
});

describe('サイドバーでの位置表示 (Reveal)', () => {
  function lastScrolled() {
    const contexts = scrollIntoView.mock.contexts;
    return contexts[contexts.length - 1] as Element | undefined;
  }

  function activeRow() {
    return document.querySelector('.sidebar .sb-file.is-active');
  }

  it('クイックオープンで開くと祖先フォルダを展開して該当ノートまでスクロールする', async () => {
    await renderApp();
    expect(document.querySelector('.sidebar')?.textContent).not.toContain('API Spec');
    scrollIntoView.mockClear();

    await userEvent.keyboard('/');
    await userEvent.type(quickOpenInput(), 'api spec{Enter}');

    await screen.findByText('Spec body.');
    expect(sidebarText('API Spec')).not.toBeNull();
    // ダイアログの候補リストも scrollIntoView を呼ぶので、最後の呼び出し先がサイドバーの行であることを待つ
    await waitFor(() => expect(lastScrolled()).toBe(activeRow()));
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'nearest' });
    expect(activeRow()?.textContent).toContain('API Spec');
  });

  it('ツリーのクリックや本文中のリンクで開いた場合もスクロールする', async () => {
    await renderApp([
      NOTE_A,
      { ...NOTE_B, body: '# Note B\n\n[Spec](./design/deep/api-spec.md)' },
      NESTED,
    ]);
    scrollIntoView.mockClear();

    await userEvent.click(sidebarText('Note B'));
    await waitFor(() => expect(lastScrolled()).toBe(activeRow()));
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'nearest' });
    scrollIntoView.mockClear();

    await userEvent.click(await screen.findByRole('link', { name: 'Spec' }));
    await screen.findByText('Spec body.');
    await waitFor(() => expect(lastScrolled()).toBe(activeRow()));
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'nearest' });
    expect(activeRow()?.textContent).toContain('API Spec');
  });

  it('新規作成したノートも、ツリーに反映されたあとでスクロールする', async () => {
    await renderApp();
    scrollIntoView.mockClear();

    await userEvent.click(screen.getByLabelText('新規ノート'));
    await userEvent.type(screen.getByPlaceholderText('ideas/new-idea.md'), 'zz/created.md{Enter}');

    await waitFor(() => expect(activeRow()?.textContent).toContain('created'));
    await waitFor(() => expect(lastScrolled()).toBe(activeRow()));
  });
});
