import { describe, it, expect } from 'vitest';

import { fuzzyMatch, rankCandidates } from './fuzzy-match';

describe('fuzzyMatch', () => {
  it('部分列でなければ null を返す', () => {
    expect(fuzzyMatch('xyz', 'design/api-spec.md')).toBeNull();
    expect(fuzzyMatch('ipa', 'api')).toBeNull();
    expect(fuzzyMatch('long-query', 'short')).toBeNull();
  });

  it('空のクエリはスコア 0 で一致する', () => {
    expect(fuzzyMatch('', 'anything')).toEqual({ score: 0, positions: [] });
    expect(fuzzyMatch('   ', 'anything')).toEqual({ score: 0, positions: [] });
  });

  it('パス区切りをまたいでマッチする', () => {
    const match = fuzzyMatch('dsgn/api', 'design/api-spec.md');
    expect(match).not.toBeNull();
    // `api` は `/` 直後のセグメントに揃う
    expect(match!.positions).toEqual([0, 2, 4, 5, 6, 7, 8, 9]);
  });

  it('大文字小文字を区別しない', () => {
    expect(fuzzyMatch('API', 'design/api-spec.md')).not.toBeNull();
    expect(fuzzyMatch('spec', 'API Spec')).not.toBeNull();
  });

  it('クエリ中の空白は無視する', () => {
    expect(fuzzyMatch('api spec', 'api-spec.md')).not.toBeNull();
    expect(fuzzyMatch('api spec', 'API Spec')).not.toBeNull();
  });

  it('日本語のタイトルにもマッチする', () => {
    expect(fuzzyMatch('設計', 'API の設計メモ')!.positions).toEqual([5, 6]);
  });

  it('小文字化で長さが変わる文字を含んでも位置がずれない', () => {
    // 'İ'.toLowerCase() は 2 code unit になる
    expect(fuzzyMatch('a', 'İİa')!.positions).toEqual([2]);
    expect(fuzzyMatch('b', 'İaB')!.positions).toEqual([2]);
    expect(fuzzyMatch('x', 'aİx')!.positions).toEqual([2]);
  });

  it('連続した一致を飛び飛びの一致より高く評価する', () => {
    const consecutive = fuzzyMatch('api', 'xapix')!;
    const scattered = fuzzyMatch('api', 'xaxpxix')!;
    expect(consecutive.score).toBeGreaterThan(scattered.score);
  });

  it('単語やパス区切りの先頭での一致を途中での一致より高く評価する', () => {
    const boundary = fuzzyMatch('spec', 'api-spec')!;
    const middle = fuzzyMatch('spec', 'apixspec')!;
    expect(boundary.score).toBeGreaterThan(middle.score);

    const segment = fuzzyMatch('api', 'docs/api.md')!;
    const inside = fuzzyMatch('api', 'docs/xapi.md')!;
    expect(segment.score).toBeGreaterThan(inside.score);
  });

  it('camelCase の境界での一致を評価する', () => {
    const camel = fuzzyMatch('spec', 'apiSpec')!;
    const flat = fuzzyMatch('spec', 'apixspec')!;
    expect(camel.score).toBeGreaterThan(flat.score);
  });

  it('同じ文字が複数あるときは最もスコアの高い位置を選ぶ', () => {
    // 先頭の `a` ではなく、セグメント先頭の `api` にまとめて揃える
    expect(fuzzyMatch('api', 'a/b/api')!.positions).toEqual([4, 5, 6]);
  });
});

describe('rankCandidates', () => {
  const candidates = [
    { path: 'design/api-spec.md', title: 'API 仕様' },
    { path: 'notes/daily.md', title: 'Daily' },
    { path: 'archive/old-design.md', title: '古い設計' },
  ];

  it('タイトルとパスのどちらにも一致しない候補を除外する', () => {
    const result = rankCandidates('daily', candidates);
    expect(result.map((r) => r.path)).toEqual(['notes/daily.md']);
  });

  it('パスだけに一致する候補も返す', () => {
    const result = rankCandidates('dsgn/api', candidates);
    expect(result.map((r) => r.path)).toEqual(['design/api-spec.md']);
    expect(result[0].pathPositions.length).toBe(8);
    expect(result[0].titlePositions).toEqual([]);
  });

  it('タイトルでの一致をパスだけの一致より上位にする', () => {
    const result = rankCandidates('roadmap', [
      { path: 'roadmap.md', title: 'Plans' },
      { path: 'plans/2025.md', title: 'Roadmap' },
    ]);
    expect(result.map((r) => r.path)).toEqual(['plans/2025.md', 'roadmap.md']);
  });

  it('スコアの高い順に並べる', () => {
    const result = rankCandidates('design', candidates);
    expect(result.map((r) => r.path)).toEqual(['design/api-spec.md', 'archive/old-design.md']);
  });
});
