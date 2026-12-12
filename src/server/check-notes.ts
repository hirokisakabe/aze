import { promises as fs } from 'node:fs';
import path from 'node:path';

import { checkNote } from '../lib/note-check';

import { listMarkdown } from './fs-notes-handler';

import type { NoteProblem } from '../lib/note-check';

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
    const content = await fs.readFile(path.join(notesRoot, notePath), 'utf8');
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
 */
export async function createMermaidParser(): Promise<MermaidParser> {
  if (typeof globalThis.document === 'undefined') {
    const { parseHTML } = await import('linkedom');
    const { window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
    Object.assign(globalThis, { window, document: window.document });
  }
  const { default: mermaid } = await import('mermaid');
  mermaid.initialize({ startOnLoad: false });

  return async (source) => {
    try {
      await mermaid.parse(source);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
}
