import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

import { parseFrontmatter } from './frontmatter';
import { resolveRelativeMarkdownNotePath, resolveRelativeNotesPath } from './markdown-links';

import type { Definition, Nodes } from 'mdast';

/**
 * `aze check` (issue #182) の検査ロジック。fs や Mermaid 本体には依存せず、存在確認と
 * Mermaid の構文検査は呼び出し側から注入する。Markdown の解析はプレビュー描画
 * (react-markdown + remark-gfm) と同じ remark パーサで行い、自前の正規表現は使わない。
 */

type NoteProblemKind = 'broken-link' | 'missing-image' | 'mermaid-error' | 'read-error';

export interface NoteProblem {
  /** notes ディレクトリ相対のノートパス。 */
  path: string;
  /** 問題箇所の 1 始まりの行番号 (frontmatter を含むファイル先頭から数える)。 */
  line: number;
  kind: NoteProblemKind;
  message: string;
}

interface NoteReference {
  kind: 'link' | 'image';
  url: string;
  line: number;
}

interface MermaidBlock {
  source: string;
  line: number;
}

interface ExtractedReferences {
  references: NoteReference[];
  mermaidBlocks: MermaidBlock[];
}

/**
 * ノート本文からリンク・画像・Mermaid ブロックを抽出する。コードブロックやインラインコード
 * 内の記法は mdast 上でリンク / 画像ノードにならないため、自然に検査対象から外れる。
 * 参照形式 (`[text][id]` / `![alt][id]`) は定義 (`[id]: url`) の URL を参照側の行で検査する。
 */
function extractReferences(content: string): ExtractedReferences {
  const { raw, body } = parseFrontmatter(content);
  // frontmatter を除いた本文を解析するため、その行数だけ行番号をずらす。
  const lineOffset = raw ? raw.split('\n').length - 1 : 0;
  const tree = unified().use(remarkParse).use(remarkGfm).parse(body);

  const references: NoteReference[] = [];
  const mermaidBlocks: MermaidBlock[] = [];
  // 定義は参照より後ろに書けるため、先に全定義を集めておく。
  const definitions = new Map<string, Definition>();

  const walk = (node: Nodes, fn: (node: Nodes) => void) => {
    fn(node);
    if ('children' in node) {
      for (const child of node.children) walk(child, fn);
    }
  };

  walk(tree, (node) => {
    // 同じ識別子の定義が複数ある場合は CommonMark どおり最初のものを使う。
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node);
    }
  });

  walk(tree, (node) => {
    const line = (node.position?.start.line ?? 1) + lineOffset;
    if (node.type === 'link' || node.type === 'image') {
      references.push({ kind: node.type, url: node.url, line });
    } else if (node.type === 'linkReference' || node.type === 'imageReference') {
      const definition = definitions.get(node.identifier);
      if (definition) {
        references.push({
          kind: node.type === 'linkReference' ? 'link' : 'image',
          url: definition.url,
          line,
        });
      }
    } else if (node.type === 'code' && node.lang?.toLowerCase() === 'mermaid') {
      mermaidBlocks.push({ source: node.value, line });
    }
  });

  return { references, mermaidBlocks };
}

/** Mermaid のエラーメッセージを 1 行に収める (キャレット行などの複数行を省く)。 */
function summarizeMermaidError(message: string): string {
  const lines = message
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length <= 1) return lines[0] ?? 'syntax error';
  return `${lines[0]} ${lines[lines.length - 1]}`;
}

export interface CheckNoteOptions {
  /** notes ディレクトリ内に存在するノートパス一覧。 */
  notePaths: ReadonlySet<string>;
  /** notes ディレクトリ相対パスのファイルが存在するか。 */
  fileExists: (path: string) => boolean | Promise<boolean>;
  /** Mermaid ソースを構文検査し、エラーならメッセージを、正常なら null を返す。 */
  parseMermaid: (source: string) => Promise<string | null>;
}

export async function checkNote(
  notePath: string,
  content: string,
  options: CheckNoteOptions
): Promise<NoteProblem[]> {
  const { references, mermaidBlocks } = extractReferences(content);
  const problems: NoteProblem[] = [];

  for (const ref of references) {
    if (ref.kind === 'link') {
      const target = resolveRelativeMarkdownNotePath(notePath, ref.url);
      if (target && !options.notePaths.has(target)) {
        problems.push({
          path: notePath,
          line: ref.line,
          kind: 'broken-link',
          message: `note not found: ${target}`,
        });
      }
    } else {
      // プレビューの画像配信 (/api/notes/assets) と同じく、エンコード済みの URL は
      // デコードした実ファイル名で確認する。
      const target = resolveRelativeNotesPath(notePath, ref.url);
      if (target && !(await options.fileExists(target))) {
        problems.push({
          path: notePath,
          line: ref.line,
          kind: 'missing-image',
          message: `file not found: ${target}`,
        });
      }
    }
  }

  for (const block of mermaidBlocks) {
    const error = await options.parseMermaid(block.source);
    if (error !== null) {
      problems.push({
        path: notePath,
        line: block.line,
        kind: 'mermaid-error',
        message: summarizeMermaidError(error),
      });
    }
  }

  return problems.sort((a, b) => a.line - b.line);
}

export function formatProblem(problem: NoteProblem): string {
  return `${problem.path}:${problem.line}: ${problem.kind}: ${problem.message}`;
}
