import { useEffect, useState } from 'react';

import type { Mermaid } from 'mermaid';

let mermaidPromise: Promise<Mermaid> | null = null;
let renderSeq = 0;

// Mermaid は大きな依存のため、ダイアグラムを含むノートを表示したときだけ読み込む。
function loadMermaid(): Promise<Mermaid> {
  mermaidPromise ??= import('mermaid')
    .then(({ default: mermaid }) => {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        suppressErrorRendering: true,
      });
      return mermaid;
    })
    .catch((error: unknown) => {
      // 読み込み失敗をキャッシュせず、次の描画で再試行できるようにする。
      mermaidPromise = null;
      throw error;
    });
  return mermaidPromise;
}

type RenderState =
  | { status: 'loading' }
  | { status: 'rendered'; svg: string }
  | { status: 'error'; message: string };

interface MermaidDiagramProps {
  source: string;
}

export function MermaidDiagram({ source }: MermaidDiagramProps) {
  const [state, setState] = useState<{ source: string; result: RenderState }>({
    source,
    result: { status: 'loading' },
  });

  useEffect(() => {
    let cancelled = false;
    // 描画 ID はダイアグラム・描画試行ごとに一意にし、複数ダイアグラム間の衝突を防ぐ。
    const id = `aze-mermaid-${++renderSeq}`;

    loadMermaid()
      .then((mermaid) => mermaid.render(id, source))
      .then(({ svg }) => {
        if (!cancelled) setState({ source, result: { status: 'rendered', svg } });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        setState({ source, result: { status: 'error', message } });
      });

    return () => {
      cancelled = true;
    };
  }, [source]);

  // source が変わった直後は、前の source の描画結果を表示しない。
  const result: RenderState = state.source === source ? state.result : { status: 'loading' };

  if (result.status === 'rendered') {
    return (
      <div
        className="md-mermaid"
        data-mermaid-state="rendered"
        dangerouslySetInnerHTML={{ __html: result.svg }}
      />
    );
  }

  if (result.status === 'error') {
    return (
      <div className="md-mermaid md-mermaid-error" data-mermaid-state="error" role="alert">
        <p className="md-mermaid-error-message">Mermaid の描画に失敗しました: {result.message}</p>
        <pre className="md-pre">
          <code className="language-mermaid">{source}</code>
        </pre>
      </div>
    );
  }

  return (
    <div className="md-mermaid" data-mermaid-state="loading" aria-busy="true">
      <pre className="md-pre">
        <code className="language-mermaid">{source}</code>
      </pre>
    </div>
  );
}
