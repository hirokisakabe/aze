import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';

import { QuickOpenDialog } from './quick-open-dialog';

import type { Note } from '../lib/data';

function note(path: string, body: string): Note {
  return { path, body, created: '2024-01-01', updated: '2024-01-01' };
}

const NOTES: Note[] = [
  note('design/api-spec.md', '---\ntitle: API 仕様\n---\n# Heading\n'),
  note('notes/daily.md', '# Daily\n'),
  note('archive/old.md', 'no heading'),
];

function renderDialog(props: Partial<Parameters<typeof QuickOpenDialog>[0]> = {}) {
  const onOpen = vi.fn();
  const onCancel = vi.fn();
  const utils = render(
    <QuickOpenDialog
      notes={NOTES}
      recentPaths={[]}
      currentPath=""
      onOpen={onOpen}
      onCancel={onCancel}
      {...props}
    />
  );
  return { ...utils, onOpen, onCancel, input: screen.getByRole('combobox') };
}

function optionTexts() {
  return screen.queryAllByRole('option').map((o) => o.textContent);
}

describe('QuickOpenDialog', () => {
  it('入力欄にフォーカスした状態で開く', () => {
    const { input } = renderDialog();
    expect(document.activeElement).toBe(input);
  });

  it('入力に応じてノートを絞り込み、タイトルとパスを表示する', async () => {
    const { input } = renderDialog();
    await userEvent.type(input, 'dsgn/api');
    expect(optionTexts()).toEqual(['API 仕様design/api-spec.md']);

    await userEvent.clear(input);
    await userEvent.type(input, 'archive');
    // 見出しも frontmatter の title もなければファイル名をタイトルにする
    expect(optionTexts()).toEqual(['oldarchive/old.md']);
  });

  it('frontmatter の title でも検索できる', async () => {
    const { input } = renderDialog();
    await userEvent.type(input, '仕様');
    expect(optionTexts()).toEqual(['API 仕様design/api-spec.md']);
  });

  it('該当するノートがないときはその旨を表示する', async () => {
    const { input } = renderDialog();
    await userEvent.type(input, 'zzzz');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByRole('status').textContent).toContain('該当するノートがありません');
  });

  it('入力が空のときは最近開いたノートを新しい順に表示し、現在のノートは除く', () => {
    renderDialog({
      recentPaths: ['notes/daily.md', 'archive/old.md', 'design/api-spec.md'],
      currentPath: 'notes/daily.md',
    });
    screen.getByText('最近開いたノート');
    expect(optionTexts()).toEqual(['oldarchive/old.md', 'API 仕様design/api-spec.md']);
  });

  it('最近開いたノートがなければその旨を表示する', () => {
    renderDialog({ recentPaths: ['notes/daily.md'], currentPath: 'notes/daily.md' });
    expect(screen.getByRole('status').textContent).toContain('最近開いたノートはありません');
  });

  it('↑ / ↓ で候補を選び、Enter で onOpen を呼ぶ', async () => {
    const { input, onOpen } = renderDialog({
      recentPaths: ['notes/daily.md', 'archive/old.md', 'design/api-spec.md'],
    });
    const options = () => screen.getAllByRole('option');
    expect(options()[0].getAttribute('aria-selected')).toBe('true');

    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(options()[2].getAttribute('aria-selected')).toBe('true');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[2].id);

    // 末尾から ↓ で先頭に戻り、先頭から ↑ で末尾に戻る
    await userEvent.keyboard('{ArrowDown}');
    expect(options()[0].getAttribute('aria-selected')).toBe('true');
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    expect(options()[1].getAttribute('aria-selected')).toBe('true');

    await userEvent.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledWith('archive/old.md');
  });

  it('絞り込み直後は先頭の候補を選択する', async () => {
    const { input, onOpen } = renderDialog({
      recentPaths: ['notes/daily.md', 'archive/old.md'],
    });
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true');
    // 絞り込み後も複数の候補が残るクエリで、選択が先頭に戻ることを確かめる
    await userEvent.type(input, 'a');
    const options = screen.getAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    expect(options[0].getAttribute('aria-selected')).toBe('true');
    await userEvent.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledWith(options[0].querySelector('.qo-path')!.textContent);
  });

  it('IME 変換中の Enter では開かない', () => {
    const { input, onOpen } = renderDialog({ recentPaths: ['notes/daily.md'] });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('Tab でフォーカスがダイアログの外に出ない', async () => {
    const { input } = renderDialog();
    await userEvent.tab();
    expect(document.activeElement).toBe(input);
  });

  it('候補のクリックで onOpen を呼ぶ', async () => {
    const { input, onOpen } = renderDialog();
    await userEvent.type(input, 'a');
    await userEvent.click(screen.getByRole('option', { name: /notes\/daily\.md/ }));
    expect(onOpen).toHaveBeenCalledWith('notes/daily.md');
  });

  it('候補がないときの Enter では何もしない', async () => {
    const { input, onOpen } = renderDialog();
    await userEvent.type(input, 'zzzz{Enter}');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('Esc で onCancel を呼ぶ', async () => {
    const { onCancel, onOpen } = renderDialog();
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('ダイアログ外のクリックで onCancel を呼び、内側のクリックでは閉じない', async () => {
    const { onCancel, container } = renderDialog();
    await userEvent.click(screen.getByRole('dialog'));
    expect(onCancel).not.toHaveBeenCalled();
    await userEvent.click(container.querySelector('.dialog-scrim')!);
    expect(onCancel).toHaveBeenCalled();
  });
});
