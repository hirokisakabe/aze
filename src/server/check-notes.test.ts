import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { checkNotesDir, createMermaidParser } from './check-notes';

let root: string;

function write(rel: string, content: string) {
  const abs = path.join(root, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

const noMermaid = () => Promise.resolve(null);

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'aze-check-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('checkNotesDir', () => {
  it('配下の .md を再帰的に検査し、node_modules と . 始まりのディレクトリは除外する', async () => {
    write('a.md', '[ok](sub/b.md)\n[ng](sub/none.md)\n');
    write('sub/b.md', '![ok](../img/a.png)\n![ng](../img/none.png)\n');
    write('img/a.png', '');
    write('node_modules/pkg/readme.md', '[ng](none.md)\n');
    write('.git/x.md', '[ng](none.md)\n');
    write('sub/.hidden/y.md', '[ng](none.md)\n');
    write('note.txt', '[ng](none.md)\n');

    const result = await checkNotesDir(root, noMermaid);
    expect(result.fileCount).toBe(2);
    expect(result.problems).toEqual([
      { path: 'a.md', line: 2, kind: 'broken-link', message: 'note not found: sub/none.md' },
      {
        path: 'sub/b.md',
        line: 2,
        kind: 'missing-image',
        message: 'file not found: img/none.png',
      },
    ]);
  });

  it('空白入りのファイル名へのリンクと画像を解決する', async () => {
    write('日本語 ノート.md', '# t\n');
    write('img/空白 入り.png', '');
    write(
      'index.md',
      '[a](<日本語 ノート.md>)\n![b](<img/空白 入り.png>)\n[c](<無い ノート.md>)\n'
    );

    const result = await checkNotesDir(root, noMermaid);
    expect(result.problems.map((p) => `${p.path}:${p.line}: ${p.message}`)).toEqual([
      'index.md:3: note not found: 無い ノート.md',
    ]);
  });

  it('ディレクトリを画像として参照している場合は存在しない扱いにする', async () => {
    write('img/dir/keep.md', '');
    write('index.md', '![a](img/dir)\n');
    const result = await checkNotesDir(root, noMermaid);
    expect(result.problems.map((p) => p.kind)).toEqual(['missing-image']);
  });

  it.skipIf(process.getuid?.() === 0)(
    '読み込めないノートは read-error として報告し、残りの検査を続ける',
    async () => {
      write('a.md', '[x](none.md)\n');
      write('b.md', '# b\n');
      chmodSync(path.join(root, 'b.md'), 0o000);

      const result = await checkNotesDir(root, noMermaid);
      expect(result.fileCount).toBe(2);
      expect(result.problems.map((p) => [p.path, p.kind])).toEqual([
        ['a.md', 'broken-link'],
        ['b.md', 'read-error'],
      ]);
    }
  );

  it('問題が無ければ空配列と検査ファイル数を返す', async () => {
    write('a.md', '# a\n[b](b.md)\n');
    write('b.md', '# b\n');
    expect(await checkNotesDir(root, noMermaid)).toEqual({ fileCount: 2, problems: [] });
  });
});

describe('createMermaidParser', () => {
  it('Mermaid の構文エラーを検出し、正しい図は通す', async () => {
    const parse = createMermaidParser();
    expect(await parse('graph TD\n  A-->B')).toBeNull();
    expect(await parse('sequenceDiagram\n  Alice->>Bob: hi')).toBeNull();
    expect(await parse('graph TD\n  A-->')).toMatch(/Parse error/);
    expect(await parse('notADiagram')).toMatch(/No diagram type detected/);
  });

  it('DOM を要求するダイアグラム (mindmap / classDiagram) も Node 上で検査できる', async () => {
    const parse = createMermaidParser();
    expect(await parse('mindmap\n  root\n    child')).toBeNull();
    expect(await parse('classDiagram\n  A <|-- B')).toBeNull();
    expect(await parse('classDiagram\n  A <|-- ')).toMatch(/Parse error/);
  });
});
