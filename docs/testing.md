# テストの実行と選び方

## PR と同じ確認

Node.js 24.x を使い、リポジトリのルートで実行します。[GitHub Actions](../.github/workflows/test.yml) も `master` 宛ての PR でこの順に実行します。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run check
```

- `npm ci` はロックファイルに従って依存パッケージを入れ直します。導入済みで依存に変更がなければ、手元での再実行は `npm test` からで十分です。
- `npm test` は [package.json](../package.json) の指定で `tests/*.test.mjs` だけを実行します。Bot の起動、`.env`、Discord や本番 DB への接続は不要です。HTTP のテストは `127.0.0.1` の空きポートで一時サーバーを開くため、ローカル通信が必要です。
- `npm run check` は放置ゲームのコマンド、画面、計算、ハンドラーの構文を調べます。ほかのファイルの構文は `node --check ファイル名` で確認できます。

## 変更箇所から選ぶ

対象を絞るときも、VM を使うテストには `--experimental-vm-modules` を付けます。複数のパスを指定できます。

```sh
node --experimental-vm-modules --test tests/image-attachment.test.mjs tests/image-command.test.mjs
```

| 対象 | テスト | 主な確認内容 |
| --- | --- | --- |
| [放置ゲーム](idle-game.md) | [idle-command](../tests/idle-command.test.mjs)・[idle-calculator](../tests/idle-calculator.test.mjs) | 画面遷移と再取得、進行計算、購入、表示値 |
| 実績連携 | [hakoniwa-achievement](../tests/hakoniwa-achievement.test.mjs) | 認証と入力の検証、HTTP と通常付与の同時実行、保存、通知の抑止 |
| Discord の引用 | [quote-permissions](../tests/quote-permissions.test.mjs) | 非公開カテゴリ、スレッド、年齢制限、返信のプレビュー |
| ロールプレイ | [roleplay-slots](../tests/roleplay-slots.test.mjs) | 登録枠の候補、モーダル、初期選択、DB 読み込み |
| 添付画像 | [image-attachment](../tests/image-attachment.test.mjs)・[image-command](../tests/image-command.test.mjs) | 形式、容量、タイムアウト、同時取得、保存・投稿の順序 |
| スタンプ一覧 | [sticker-html](../tests/sticker-html.test.mjs) | HTML のエスケープと画像 URL の検証 |
| ロスアカ連携 | [rev2-graphql](../tests/rev2-graphql.test.mjs)・[scenario-notifications](../tests/scenario-notifications.test.mjs) | リクエスト、異常応答、通知の順序と文字数境界 |
| A.R.C. 資源レート | [arc-rates](../tests/arc-rates.test.mjs) | 日付の切り替え、基準値、前日比、グラフ |
| HTTP・WebSocket 依存 | [http-dependencies](../tests/http-dependencies.test.mjs) | axios の通信、Discord REST の応答、ws の受信 |

## テストを追加するとき

通常の回帰テストは `tests/` 直下に `*.test.mjs` として置きます。純粋関数は直接 import できます。コマンドやイベント処理を単体で呼ぶ場合は、[loadWithMocks](../tests/helpers/load-with-mocks.mjs) にソース文字列、import 名ごとの代替実装、必要なグローバル変数を渡せます。[引用のテスト](../tests/quote-permissions.test.mjs) に使用例があります。

呼び出すたびに新しい VM コンテキストを作ります。指定していない静的 import はエラーになります。渡したオブジェクトの中身は共有されるので、状態を持つモックはケースごとに用意します。複数の実モジュールを同じ状態で動かす場合は、[実績連携のテスト](../tests/hakoniwa-achievement.test.mjs) のように依存関係を明示して読み込みます。

## Docker イメージを変更したとき

[ビルドコンテキストのテスト](../tests/docker/build-context.test.mjs) は手動実行です。Linux arm64 のイメージをビルドして実行できる Docker 環境が必要です。

```sh
node --test tests/docker/build-context.test.mjs
```

Git 管理下のファイルから検証用ディレクトリを作り、古い依存を模したファイルを混ぜてもイメージ内に持ち込まれないことを確認します。Bot は起動しません。検証ディレクトリ、結果の JSON、ビルドしたイメージは実行後も残ります。保存場所とイメージ名は出力で確認できます。
