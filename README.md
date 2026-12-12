# aze

[![npm version](https://img.shields.io/npm/v/aze-cli.svg)](https://www.npmjs.com/package/aze-cli)

ローカルの Markdown ディレクトリをブラウザで編集する CLI ツール。

## 必要環境

- Node.js 24 以上

## インストール

```sh
npm install -g aze-cli
```

## 使い方

`aze serve <notes>` でローカルサーバーが起動し、ブラウザ上のエディタでそのディレクトリの Markdown を編集できる。

```sh
aze serve ./notes
aze serve ./notes --port 4321     # ポート指定 (default: 4321)
```

インストールせずに試す場合は、`npx aze-cli serve ./notes` でも実行できる。

### 壊れた参照の検査

`aze check <notes>` で、ディレクトリ配下の全 `.md` (`node_modules` と `.` 始まりのファイル・ディレクトリは除く) を走査し、次の問題を一覧表示する。

- ノート間リンク切れ: 相対パスの Markdown リンク (`[text](path.md)` / `[text](<path with space.md>)` / 参照形式) の解決先ノートが存在しない
- 画像パス: `![alt](path)` の相対パスのファイルが存在しない
- Mermaid の構文エラー: ` ```mermaid ` コードブロックが Mermaid として解析できない

```sh
aze check ./notes
```

問題は `<相対パス>:<行番号>: <種別>: <内容>` の形式で 1 行ずつ出力する。問題が 1 件以上あれば終了コード 1、なければ検査したファイル数を表示して終了コード 0 で終わるため、AI コーディングエージェントの編集後チェックや hook・CI に組み込める。

```text
index.md:12: broken-link: note not found: sub/無い ノート.md
sub/memo.md:3: missing-image: file not found: images/diagram.png
sub/memo.md:20: mermaid-error: Parse error on line 3: Expecting 'NODE_STRING', got 'EOF'
```

外部 URL の死活や見出しアンカー (`path.md#heading`) の存在は検査しない。
