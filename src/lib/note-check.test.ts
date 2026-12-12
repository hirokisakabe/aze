import { describe, expect, it } from 'vitest';

import { checkNote, formatProblem } from './note-check';

import type { CheckNoteOptions } from './note-check';

function options(overrides: Partial<CheckNoteOptions> = {}): CheckNoteOptions {
  return {
    notePaths: new Set(['index.md', 'sub/note.md', 'sub/日本語 ノート.md']),
    fileExists: (path) => path === 'images/ok.png' || path === 'images/空白 入り.png',
    parseMermaid: () => Promise.resolve(null),
    ...overrides,
  };
}

describe('checkNote: ノート間リンク', () => {
  it('解決先ノートが存在しない相対リンクを報告する', async () => {
    const problems = await checkNote(
      'index.md',
      '# t\n\n[a](sub/note.md)\n[b](sub/none.md)\n',
      options()
    );
    expect(problems).toEqual([
      { path: 'index.md', line: 4, kind: 'broken-link', message: 'note not found: sub/none.md' },
    ]);
  });

  it('ノートのディレクトリ基準で ../ を解決する', async () => {
    const problems = await checkNote(
      'sub/note.md',
      '[ok](../index.md)\n[ng](../gone.md)\n',
      options()
    );
    expect(problems.map((p) => p.message)).toEqual(['note not found: gone.md']);
  });

  it('<> で囲んだ空白入りパスと URL エンコード済みパスを解決する', async () => {
    const content = [
      '[a](<sub/日本語 ノート.md>)',
      '[b](sub/%E6%97%A5%E6%9C%AC%E8%AA%9E%20%E3%83%8E%E3%83%BC%E3%83%88.md)',
      '[c](<sub/無い ノート.md>)',
      '[d](sub/%E7%84%A1%E3%81%84.md)',
    ].join('\n');
    const problems = await checkNote('index.md', content, options());
    expect(problems.map((p) => [p.line, p.message])).toEqual([
      [3, 'note not found: sub/無い ノート.md'],
      [4, 'note not found: sub/無い.md'],
    ]);
  });

  it('外部リンク・mailto・見出しアンカー付きリンクの存在確認はしない', async () => {
    const content = [
      '[a](https://example.com/missing.md)',
      '[b](http://example.com/x.md)',
      '[c](mailto:a@example.com)',
      '[d](#heading)',
      '[e](sub/note.md#no-such-heading)',
      'https://example.com/autolink.md',
    ].join('\n');
    expect(await checkNote('index.md', content, options())).toEqual([]);
  });
});

describe('checkNote: 画像', () => {
  it('存在しない相対パスの画像を報告する', async () => {
    const content = '![ok](images/ok.png)\n![ng](images/none.png)\n';
    expect(await checkNote('index.md', content, options())).toEqual([
      {
        path: 'index.md',
        line: 2,
        kind: 'missing-image',
        message: 'file not found: images/none.png',
      },
    ]);
  });

  it('空白入り・エンコード済みの画像パスを実ファイル名で確認する', async () => {
    const content = [
      '![a](<images/空白 入り.png>)',
      '![b](images/%E7%A9%BA%E7%99%BD%20%E5%85%A5%E3%82%8A.png)',
      '![c](<images/無い 画像.png>)',
    ].join('\n');
    const problems = await checkNote('index.md', content, options());
    expect(problems.map((p) => [p.line, p.message])).toEqual([
      [3, 'file not found: images/無い 画像.png'],
    ]);
  });

  it('ノートのディレクトリ基準で解決し、外部 URL や aze-asset は対象外にする', async () => {
    const seen: string[] = [];
    const content = [
      '![a](../images/ok.png)',
      '![b](https://example.com/x.png)',
      '![c](aze-asset:abc)',
      '![d](data:image/png;base64,AAAA)',
    ].join('\n');
    const problems = await checkNote(
      'sub/note.md',
      content,
      options({
        fileExists: (path) => {
          seen.push(path);
          return true;
        },
      })
    );
    expect(problems).toEqual([]);
    expect(seen).toEqual(['images/ok.png']);
  });
});

describe('checkNote: パスの正規化', () => {
  it('エンコードされた .. や / で notes ディレクトリの外を指す画像は検査しない', async () => {
    const seen: string[] = [];
    const content = [
      '![a](%2E%2E/%2E%2E/secret.png)',
      '![b](..%2F..%2Fsecret.png)',
      '![c](sub%2Fx.png)',
    ].join('\n');
    const problems = await checkNote(
      'sub/note.md',
      content,
      options({
        fileExists: (path) => {
          seen.push(path);
          return false;
        },
      })
    );
    expect(problems).toEqual([]);
    expect(seen).toEqual([]);
  });

  it('エンコードされた .. はデコード後に正規化して notes ディレクトリ内で解決する', async () => {
    const content = '![a](%2E%2E/images/none.png)\n';
    const problems = await checkNote('sub/note.md', content, options());
    expect(problems.map((p) => p.message)).toEqual(['file not found: images/none.png']);
  });
});

describe('checkNote: 参照形式', () => {
  it('参照形式のリンク・画像を定義の URL で検査し、参照側の行で報告する', async () => {
    const content = [
      '[ok][good] [ng][bad] [collapsed][] ![img][pic]',
      '',
      '[undefined-ref][nothing]',
      '',
      '[good]: sub/note.md',
      '[bad]: <sub/無い.md>',
      '[collapsed]: gone.md',
      '[pic]: images/none.png',
    ].join('\n');
    const problems = await checkNote('index.md', content, options());
    expect(problems.map((p) => [p.line, p.kind, p.message])).toEqual([
      [1, 'broken-link', 'note not found: sub/無い.md'],
      [1, 'broken-link', 'note not found: gone.md'],
      [1, 'missing-image', 'file not found: images/none.png'],
    ]);
  });
});

describe('checkNote: Mermaid', () => {
  it('mermaid コードブロックを構文検査し、エラーをブロック開始行で報告する', async () => {
    const content =
      '# t\n\n```mermaid\ngraph TD\n  A-->\n```\n\n```mermaid\ngraph TD\n  A-->B\n```\n';
    const sources: string[] = [];
    const problems = await checkNote(
      'index.md',
      content,
      options({
        parseMermaid: (source) => {
          sources.push(source);
          return Promise.resolve(
            source.endsWith('A-->')
              ? "Parse error on line 2:\ngraph TD  A-->\n-------------^\nExpecting 'NODE_STRING', got 'EOF'"
              : null
          );
        },
      })
    );
    expect(sources).toEqual(['graph TD\n  A-->', 'graph TD\n  A-->B']);
    expect(problems).toEqual([
      {
        path: 'index.md',
        line: 3,
        kind: 'mermaid-error',
        message: "Parse error on line 2: Expecting 'NODE_STRING', got 'EOF'",
      },
    ]);
  });

  it('mermaid 以外のコードブロックは検査しない', async () => {
    let called = false;
    await checkNote(
      'index.md',
      '```js\nconst a = 1;\n```\n',
      options({
        parseMermaid: () => {
          called = true;
          return Promise.resolve('error');
        },
      })
    );
    expect(called).toBe(false);
  });
});

describe('checkNote: コードブロック内の除外と行番号', () => {
  it('fenced code・インデントコード・インラインコード内のリンク / 画像記法は検査しない', async () => {
    const content = [
      '```md',
      '[a](missing.md)',
      '![b](missing.png)',
      '```',
      '',
      '~~~',
      '[c](missing.md)',
      '~~~',
      '',
      '    [d](missing.md)',
      '',
      '`[e](missing.md)`',
    ].join('\n');
    expect(await checkNote('index.md', content, options())).toEqual([]);
  });

  it('frontmatter を含むファイル先頭からの行番号で報告する', async () => {
    const content = '---\ntitle: t\ntags: [a]\n---\n# t\n\n[x](none.md)\n';
    const problems = await checkNote('index.md', content, options());
    expect(problems.map((p) => p.line)).toEqual([7]);
  });

  it('問題を行番号順に並べる', async () => {
    const content = '```mermaid\nbad\n```\n[x](none.md)\n![y](none.png)\n';
    const problems = await checkNote(
      'index.md',
      content,
      options({ parseMermaid: () => Promise.resolve('error') })
    );
    expect(problems.map((p) => [p.line, p.kind])).toEqual([
      [1, 'mermaid-error'],
      [4, 'broken-link'],
      [5, 'missing-image'],
    ]);
  });
});

describe('formatProblem', () => {
  it('<相対パス>:<行番号>: <種別>: <内容> の形式にする', () => {
    expect(
      formatProblem({
        path: 'sub/a b.md',
        line: 12,
        kind: 'broken-link',
        message: 'note not found: c.md',
      })
    ).toBe('sub/a b.md:12: broken-link: note not found: c.md');
  });
});
