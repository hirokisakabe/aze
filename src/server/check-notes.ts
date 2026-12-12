import { promises as fs } from 'node:fs';
import path from 'node:path';

import { checkNote } from '../lib/note-check';

import { listMarkdown } from './fs-notes-handler';

import type { NoteProblem } from '../lib/note-check';
import type { Mermaid } from 'mermaid';

/**
 * `aze check <notes-dir>` (issue #182) の fs 側。notes ディレクトリ配下の .md を
 * (サイドバーと同じ規則で `node_modules` と `.` 始まりを除外して) 再帰的に走査し、
 * 各ノートの壊れた参照を集める。
 */

export type MermaidParser = (source: string) => Promise<string | null>;

export interface CheckNotesResult {
  /** 検査したノート数。 */
  fileCount: number;
  problems: NoteProblem[];
}

async function isFile(abs: string): Promise<boolean> {
  try {
    return (await fs.stat(abs)).isFile();
  } catch {
    return false;
  }
}

export async function checkNotesDir(
  notesRoot: string,
  parseMermaid: MermaidParser
): Promise<CheckNotesResult> {
  const notePaths = (await listMarkdown(notesRoot)).sort();
  const notePathSet = new Set(notePaths);
  const problems: NoteProblem[] = [];

  for (const notePath of notePaths) {
    let content: string;
    try {
      content = await fs.readFile(path.join(notesRoot, notePath), 'utf8');
    } catch (error) {
      // 1 ファイルの読み込み失敗 (権限・走査中の削除など) で全体の結果を失わないよう、
      // 問題として記録して検査を続ける。
      const message = error instanceof Error ? error.message : String(error);
      problems.push({ path: notePath, line: 1, kind: 'read-error', message });
      continue;
    }
    problems.push(
      ...(await checkNote(notePath, content, {
        notePaths: notePathSet,
        fileExists: (rel) => isFile(path.join(notesRoot, rel)),
        parseMermaid,
      }))
    );
  }

  return { fileCount: notePaths.length, problems };
}

/**
 * Node 上で Mermaid の構文検査器を作る。Mermaid は一部のダイアグラム (mindmap / classDiagram
 * など) の parse 時にも DOMPurify 経由で DOM を要求するため、check コマンド内に限って
 * linkedom の軽量 DOM をグローバルに差し込んでから読み込む。描画は行わない。
 * 重い mermaid / linkedom の読み込みは、最初の mermaid ブロックを検査するときまで遅延する。
 */
export function createMermaidParser(): MermaidParser {
  let mermaidPromise: Promise<Mermaid> | null = null;

  const loadMermaid = async (): Promise<Mermaid> => {
    if (typeof globalThis.document === 'undefined') {
      const { parseHTML } = await import('linkedom');
      const { window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
      Object.assign(globalThis, { window, document: window.document });
    }
    const { default: mermaid } = await import('mermaid');
    mermaid.initialize({ startOnLoad: false });
    return mermaid;
  };

  return async (source) => {
    mermaidPromise ??= loadMermaid();
    const mermaid = await mermaidPromise;
    try {
      await mermaid.parse(source);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
}
