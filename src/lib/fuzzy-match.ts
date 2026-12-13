// Fuzzy matching used by the quick open palette.
//
// The query must appear in the target as a case-insensitive subsequence. Among
// all ways to align it, the one with the highest score is chosen (dynamic
// programming), so `dsgn/api` against `design/api-spec.md` aligns `api` to the
// segment after `/` rather than to scattered letters. The score favours:
//
// - consecutive runs of matched characters,
// - matches at the start of the string, of a path segment (after `/`), or of a
//   word (after `-`, `_`, `.`, whitespace, or at a camelCase boundary),
// - few and short gaps between matched characters.

const SCORE_MATCH = 16;
const BONUS_CONSECUTIVE = 8;
const BONUS_START = 10;
const BONUS_PATH_SEPARATOR = 9;
const BONUS_WORD_SEPARATOR = 7;
const BONUS_CAMEL = 5;
const BONUS_FIRST_CHAR_MULTIPLIER = 2;
const PENALTY_GAP_START = 3;
const PENALTY_GAP_EXTENSION = 1;
const PENALTY_LEADING_PER_CHAR = 0.5;
const PENALTY_LEADING_MAX = 8;
const PENALTY_LENGTH_PER_CHAR = 0.05;

const WORD_SEPARATORS = new Set(['-', '_', '.', ' ', '\t']);

export interface FuzzyMatch {
  score: number;
  /** Indices in the target string that matched the query characters, ascending. */
  positions: number[];
}

// Lower-case one UTF-16 code unit at a time so the result keeps the original
// length and indices line up with `target` (e.g. `'İ'.toLowerCase()` is two
// code units). Characters whose lower-case form changes length are kept as is.
function lowerPreservingLength(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const lower = text[i].toLowerCase();
    out += lower.length === 1 ? lower : text[i];
  }
  return out;
}

function boundaryBonus(target: string, index: number): number {
  if (index === 0) return BONUS_START;
  const prev = target[index - 1];
  if (prev === '/') return BONUS_PATH_SEPARATOR;
  if (WORD_SEPARATORS.has(prev)) return BONUS_WORD_SEPARATOR;
  const cur = target[index];
  if (prev === prev.toLowerCase() && prev !== prev.toUpperCase() && cur !== cur.toLowerCase()) {
    return BONUS_CAMEL;
  }
  return 0;
}

/**
 * Score `target` against `query`. Returns null when the query is not a
 * (case-insensitive) subsequence of the target. Whitespace in the query is
 * ignored, so `api spec` matches both `API Spec` and `api-spec.md`. An empty
 * query matches everything with score 0.
 */
export function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
  const q = lowerPreservingLength(query.replace(/\s+/g, ''));
  if (q.length === 0) return { score: 0, positions: [] };
  const t = lowerPreservingLength(target);
  const m = q.length;
  const n = t.length;
  if (m > n) return null;

  // Quick rejection before allocating the DP tables.
  let k = 0;
  for (let j = 0; j < n && k < m; j++) {
    if (t[j] === q[k]) k++;
  }
  if (k < m) return null;

  const bonuses = new Array<number>(n);
  for (let j = 0; j < n; j++) bonuses[j] = boundaryBonus(target, j);

  // score[i][j]: best score matching q[0..i] with q[i] placed at t[j].
  // prev[i][j]: where q[i-1] was placed for that best score.
  const score: Float64Array[] = [];
  const prev: Int32Array[] = [];
  for (let i = 0; i < m; i++) {
    const row = new Float64Array(n).fill(-Infinity);
    const back = new Int32Array(n).fill(-1);
    // Best value of (score[i-1][k] + k) over k < j - 1, used for non-adjacent
    // predecessors: gap = j - k - 1, penalty = start + (gap - 1) * extension.
    let bestFar = -Infinity;
    let bestFarIndex = -1;
    for (let j = 0; j < n; j++) {
      if (i > 0 && j >= 2) {
        const candidate = score[i - 1][j - 2] + (j - 2) * PENALTY_GAP_EXTENSION;
        if (candidate > bestFar) {
          bestFar = candidate;
          bestFarIndex = j - 2;
        }
      }
      if (t[j] !== q[i]) continue;
      const bonus = bonuses[j];
      if (i === 0) {
        const leading = Math.min(j * PENALTY_LEADING_PER_CHAR, PENALTY_LEADING_MAX);
        row[j] = SCORE_MATCH + bonus * BONUS_FIRST_CHAR_MULTIPLIER - leading;
        continue;
      }
      if (j > 0 && score[i - 1][j - 1] > -Infinity) {
        const adjacent = score[i - 1][j - 1] + SCORE_MATCH + BONUS_CONSECUTIVE + bonus;
        if (adjacent > row[j]) {
          row[j] = adjacent;
          back[j] = j - 1;
        }
      }
      if (bestFar > -Infinity) {
        const gapped =
          bestFar -
          (j - 1) * PENALTY_GAP_EXTENSION -
          PENALTY_GAP_START +
          PENALTY_GAP_EXTENSION +
          SCORE_MATCH +
          bonus;
        if (gapped > row[j]) {
          row[j] = gapped;
          back[j] = bestFarIndex;
        }
      }
    }
    score.push(row);
    prev.push(back);
  }

  let best = -Infinity;
  let end = -1;
  for (let j = 0; j < n; j++) {
    if (score[m - 1][j] > best) {
      best = score[m - 1][j];
      end = j;
    }
  }
  if (end < 0) return null;

  const positions = new Array<number>(m);
  let j = end;
  for (let i = m - 1; i >= 0; i--) {
    positions[i] = j;
    j = prev[i][j];
  }
  return { score: best - n * PENALTY_LENGTH_PER_CHAR, positions };
}

/** Bonus added when the query matches the note title, so title hits rank above path-only hits. */
const TITLE_MATCH_BONUS = 12;

export interface QuickOpenCandidate {
  path: string;
  title: string;
}

export interface RankedCandidate extends QuickOpenCandidate {
  score: number;
  titlePositions: number[];
  pathPositions: number[];
}

/**
 * Filter candidates by `query` (matched against both title and path) and sort
 * them by descending score. Ties are broken by path so results are deterministic.
 */
export function rankCandidates(query: string, candidates: QuickOpenCandidate[]): RankedCandidate[] {
  const ranked: RankedCandidate[] = [];
  for (const candidate of candidates) {
    const titleMatch = fuzzyMatch(query, candidate.title);
    const pathMatch = fuzzyMatch(query, candidate.path);
    if (!titleMatch && !pathMatch) continue;
    const titleScore = titleMatch ? titleMatch.score + TITLE_MATCH_BONUS : -Infinity;
    const pathScore = pathMatch ? pathMatch.score : -Infinity;
    ranked.push({
      ...candidate,
      score: Math.max(titleScore, pathScore),
      titlePositions: titleMatch?.positions ?? [],
      pathPositions: pathMatch?.positions ?? [],
    });
  }
  return ranked.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
}
