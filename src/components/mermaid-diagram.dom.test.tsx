import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { MermaidConfig } from 'mermaid';

const mermaidMock = vi.hoisted(() => ({
  loads: 0,
  initialize: vi.fn<(config: MermaidConfig) => void>(),
  render: vi.fn<(id: string, text: string) => Promise<{ svg: string }>>(),
}));

vi.mock('mermaid', () => {
  mermaidMock.loads += 1;
  return {
    default: { initialize: mermaidMock.initialize, render: mermaidMock.render },
  };
});

async function loadMarkdownPreview() {
  const { MarkdownPreview } = await import('./markdown');
  return MarkdownPreview;
}

function svgFor(id: string, text: string) {
  return `<svg id="${id}" data-testid="mermaid-svg"><text>${text}</text></svg>`;
}

const FLOWCHART = 'flowchart LR\n  A[Markdown] --> B[Mermaid]';

beforeEach(() => {
  vi.resetModules();
  mermaidMock.loads = 0;
  mermaidMock.initialize.mockReset();
  mermaidMock.render.mockReset();
  mermaidMock.render.mockImplementation(async (id, text) => ({ svg: svgFor(id, text) }));
});

describe('MarkdownPreview の Mermaid 表示', () => {
  it('mermaid コードブロックを SVG ダイアグラムとして描画する', async () => {
    const MarkdownPreview = await loadMarkdownPreview();
    const { container } = render(
      <MarkdownPreview content={'```mermaid\n' + FLOWCHART + '\n```'} />
    );

    const svg = await screen.findByTestId('mermaid-svg');
    expect(svg.closest('.md-mermaid')?.getAttribute('data-mermaid-state')).toBe('rendered');
    expect(container.querySelector('pre')).toBeNull();
    expect(mermaidMock.render).toHaveBeenCalledWith(expect.any(String), FLOWCHART);
    expect(mermaidMock.loads).toBe(1);
  });

  it('strict な securityLevel で Mermaid を初期化する', async () => {
    const MarkdownPreview = await loadMarkdownPreview();
    render(<MarkdownPreview content={'```mermaid\n' + FLOWCHART + '\n```'} />);

    await screen.findByTestId('mermaid-svg');
    expect(mermaidMock.initialize).toHaveBeenCalledTimes(1);
    expect(mermaidMock.initialize).toHaveBeenCalledWith({
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
    });
  });

  it('1つのノート内の複数ダイアグラムを衝突しない ID で描画する', async () => {
    const MarkdownPreview = await loadMarkdownPreview();
    render(
      <MarkdownPreview
        content={'```mermaid\ngraph TD\n  A-->B\n```\n\n```mermaid\ngraph TD\n  C-->D\n```'}
      />
    );

    await waitFor(() => expect(screen.getAllByTestId('mermaid-svg')).toHaveLength(2));
    const ids = mermaidMock.render.mock.calls.map(([id]) => id);
    expect(new Set(ids).size).toBe(2);
  });

  it('構文エラー時はクラッシュせずエラーメッセージと元のソースを表示する', async () => {
    mermaidMock.render.mockRejectedValue(new Error('Parse error on line 1'));
    const MarkdownPreview = await loadMarkdownPreview();
    render(<MarkdownPreview content={'# Title\n\n```mermaid\nnot a diagram\n```\n\nafter'} />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Parse error on line 1');
    expect(alert.querySelector('pre.md-pre code')?.textContent).toContain('not a diagram');
    expect(screen.getByRole('heading', { name: 'Title' })).toBeTruthy();
    expect(screen.getByText('after')).toBeTruthy();
  });

  it('ソース更新後に古い非同期描画結果を表示しない', async () => {
    let resolveFirst: (value: { svg: string }) => void = () => {};
    mermaidMock.render.mockImplementationOnce(
      (_id, _text) =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        })
    );
    const MarkdownPreview = await loadMarkdownPreview();
    const { rerender } = render(<MarkdownPreview content={'```mermaid\ngraph TD\n  Old\n```'} />);
    await waitFor(() => expect(mermaidMock.render).toHaveBeenCalledTimes(1));

    rerender(<MarkdownPreview content={'```mermaid\ngraph TD\n  New\n```'} />);
    const svg = await screen.findByTestId('mermaid-svg');
    expect(svg.textContent).toContain('New');

    resolveFirst({ svg: '<svg data-testid="stale-svg"></svg>' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId('stale-svg')).toBeNull();
    expect(screen.getByTestId('mermaid-svg').textContent).toContain('New');
  });

  it('mermaid 以外のコードブロックは従来どおり表示し Mermaid を読み込まない', async () => {
    const MarkdownPreview = await loadMarkdownPreview();
    const { container } = render(
      <MarkdownPreview content={'```ts\nconst x = 1;\n```\n\n```\nplain\n```'} />
    );

    const pres = container.querySelectorAll('pre.md-pre');
    expect(pres).toHaveLength(2);
    expect(pres[0].querySelector('code.language-ts')?.textContent).toContain('const x = 1;');
    expect(pres[1].querySelector('code')?.textContent).toContain('plain');
    expect(container.querySelector('.md-mermaid')).toBeNull();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mermaidMock.loads).toBe(0);
    expect(mermaidMock.render).not.toHaveBeenCalled();
  });
});
