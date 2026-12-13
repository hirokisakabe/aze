import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';

import { noteTitle, type Note } from '../lib/data';
import { parseFrontmatter } from '../lib/frontmatter';
import { rankCandidates, type QuickOpenCandidate } from '../lib/fuzzy-match';

const MAX_RESULTS = 50;

interface QuickOpenDialogProps {
  notes: Note[];
  /** Paths opened in this session, most recent first. */
  recentPaths: string[];
  currentPath: string;
  onOpen: (path: string) => void;
  onCancel: () => void;
}

interface Item extends QuickOpenCandidate {
  titlePositions: number[];
  pathPositions: number[];
}

// frontmatter の title を優先し、なければサイドバーと同じく見出しかファイル名を使う。
// frontmatter 内の `# ...` (YAML コメント) を見出しと誤認しないよう、本文だけを渡す。
function candidateTitle(note: Note): string {
  const parsed = parseFrontmatter(note.body);
  const entry = parsed.entries.find((e) => e.key === 'title');
  if (entry && typeof entry.value === 'string' && entry.value.trim()) return entry.value.trim();
  return noteTitle({ ...note, body: parsed.body });
}

function highlight(text: string, positions: number[]): ReactNode {
  if (positions.length === 0) return text;
  const hit = new Set(positions);
  const parts: ReactNode[] = [];
  let run = '';
  let runIsHit = false;
  const flush = (key: number) => {
    if (!run) return;
    parts.push(runIsHit ? <mark key={key}>{run}</mark> : run);
    run = '';
  };
  for (let i = 0; i < text.length; i++) {
    const isHit = hit.has(i);
    if (isHit !== runIsHit) {
      flush(i);
      runIsHit = isHit;
    }
    run += text[i];
  }
  flush(text.length);
  return parts;
}

export function QuickOpenDialog({
  notes,
  recentPaths,
  currentPath,
  onOpen,
  onCancel,
}: QuickOpenDialogProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const candidates = useMemo(
    () => notes.map((note) => ({ path: note.path, title: candidateTitle(note) })),
    [notes]
  );

  const items = useMemo<Item[]>(() => {
    if (query.trim() === '') {
      const byPath = new Map(candidates.map((c) => [c.path, c]));
      return recentPaths
        .filter((path) => path !== currentPath)
        .flatMap((path) => {
          const candidate = byPath.get(path);
          return candidate ? [{ ...candidate, titlePositions: [], pathPositions: [] }] : [];
        });
    }
    return rankCandidates(query, candidates).slice(0, MAX_RESULTS);
  }, [query, candidates, recentPaths, currentPath]);

  const clampedIndex = Math.min(activeIndex, Math.max(items.length - 1, 0));

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [clampedIndex, items]);

  const select = (index: number) => {
    const item = items[index];
    if (item) onOpen(item.path);
  };

  const optionId = (index: number) => `${listId}-option-${index}`;
  const isEmptyQuery = query.trim() === '';

  return (
    <div className="dialog-scrim" onClick={onCancel}>
      <div
        className="dialog quick-open"
        role="dialog"
        aria-modal="true"
        aria-label="クイックオープン"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-row">
          <input
            ref={inputRef}
            className="dialog-input"
            value={query}
            placeholder="ノートのタイトルやパスで検索"
            spellCheck={false}
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={items.length > 0 ? optionId(clampedIndex) : undefined}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              // 処理したキーは window の keydown ハンドラ (edit モードの Esc で編集を取り消す等) に届けない
              if (['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab'].includes(e.key)) {
                e.stopPropagation();
              }
              if (e.key === 'Tab') {
                // フォーカスをダイアログの外へ出さない
                e.preventDefault();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (items.length > 0) setActiveIndex((clampedIndex + 1) % items.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (items.length > 0)
                  setActiveIndex((clampedIndex - 1 + items.length) % items.length);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                select(clampedIndex);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onCancel();
              }
            }}
          />
        </div>
        {isEmptyQuery && items.length > 0 && <div className="qo-section">最近開いたノート</div>}
        <ul ref={listRef} id={listId} className="qo-list" role="listbox" aria-label="ノート">
          {items.map((item, index) => {
            const active = index === clampedIndex;
            return (
              <li
                key={item.path}
                id={optionId(index)}
                className={'qo-item' + (active ? ' is-active' : '')}
                role="option"
                aria-selected={active}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => {
                  if (!active) setActiveIndex(index);
                }}
                onClick={() => select(index)}
              >
                <span className="qo-title">{highlight(item.title, item.titlePositions)}</span>
                <span className="qo-path">{highlight(item.path, item.pathPositions)}</span>
              </li>
            );
          })}
        </ul>
        <div className="qo-empty" role="status">
          {items.length === 0 &&
            (isEmptyQuery ? '最近開いたノートはありません' : '該当するノートがありません')}
        </div>
        <div className="dialog-hint">
          <kbd>↑</kbd>
          <kbd>↓</kbd> で選択 → <kbd>Enter</kbd> で開く。<kbd>Esc</kbd> で閉じる。
        </div>
      </div>
    </div>
  );
}
