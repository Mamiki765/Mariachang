# 放置ゲーム `/idle` の開発ガイド

## 変更箇所の探し方

| 変更したいもの | 読み始める場所 |
| --- | --- |
| 開始画面・解禁条件・ボタンの振り分け | [commands/slashs/idle.mjs](../commands/slashs/idle.mjs) の `execute`、`navigationViews`、`collector.on("collect")` |
| 画面の説明とボタン | [idle-game/ui-builder.mjs](../idle-game/ui-builder.mjs) の各 `build…View` |
| 購入・リセット・チャレンジ・設定 | [idle-game/handlers.mjs](../idle-game/handlers.mjs) の各 `handle…` |
| 進行・生産倍率・価格計算 | [idle-game/idle-game-calculator.mjs](../idle-game/idle-game-calculator.mjs) |
| 施設・アップグレードの設定 | [idle-game/game-settings.mjs](../idle-game/game-settings.mjs) を [config.mjs](../config.mjs) の `config.idle` から参照 |
| 進行状態とチップ残高の保存先 | [models/database.mjs](../models/database.mjs) の `IdleGame` と `Point` |

## 実装済みの処理

### 画面を開いてから閉じるまで

1. 通常の初回表示では `Point` と `IdleGame` を取得し、なければ作成する。`getSingleUserUIData(userId, true)` で進行を反映し、ランキングスコアの更新要否も調べる。
2. 初回表示と再描画は `buildIdleView` が `viewBuilders` から描画関数を選ぶ。たとえばスキル画面では説明とボタンで価格を共有し、購入時は `handleSkillUpgrade` がDBから読み直したレベルで再計算する。
3. 画面切替時やハンドラーが再描画を求めたときは、`getSingleUserUIData` と `Point.findOne` を並行実行する。コレクター終了時には、最後に表示できたデータで工場画面を描く。

ランキングとプロフィールは専用の経路を通り、ゲームのボタン操作を待つコレクターを作らない。プロフィールでも `getSingleUserUIData` を呼ぶため、進行の保存が発生する。

### 進行と表示の計算

**`getSingleUserUIData` はDBに書き込む。** ゲーム状態、Mee6レベル、実績を取得し、`calculateOfflineProgress` で経過分を計算する。`IdleGame.update` で保存した後、`calculateDisplayData` で表示用の値を作る。手元の状態から表示値だけを求める場合は、DBにアクセスしない `calculateDisplayData` を使える。

進行と表示は `calculateProductionFactors` と `calculateProductionRate` を共有する。ただしジェネレーターパワー（GP）の扱いは異なる。経過分には開始時と終了時の工場あたりの倍率を平均してからソフトキャップを適用し、画面には現在のGPから計算した倍率を使う。

[tasks/pizza-distributor.mjs](../tasks/pizza-distributor.mjs) の `startPizzaDistribution` は、`config.isProduction` が真のときに10分ごとに `updateAllUsersIdleGame` を実行する。ここでも `calculateOfflineProgress` を使い、複数ユーザー分を `bulkCreate` の `updateOnDuplicate` で一括更新する。

## 残っている注意点

- 画面からの保存と定期更新は、取得から書き込みまでを共通のロックや更新条件で保護していない。同じユーザーの操作と重なると、古い計算結果で新しい状態を上書きする可能性がある。下記のテストでは実DBでの競合は検証していない。
- `calculateOfflineProgress` は内部で現在時刻を取得し、入力の `ipUpgrades.generators` に含まれるオブジェクトの `amount` を更新する。計算前後を比較するときは、元の値を別に保持する。

## 回帰テスト

Node.js 24 で依存パッケージを導入後、リポジトリのルートから実行する。全体の検証手順は[テストガイド](testing.md)を参照。

```sh
node --experimental-vm-modules --test tests/idle-command.test.mjs tests/idle-calculator.test.mjs
```

- [idle-command.test.mjs](../tests/idle-command.test.mjs) は実際のコマンドを読み込み、周辺処理をスタブに置き換えて画面遷移、操作後の再取得、失敗時や終了時の表示を検証する。
- [idle-calculator.test.mjs](../tests/idle-calculator.test.mjs) は実際の設定・計算式・Discordのビルダーを使い、オフライン進行、GPの平均と現在値、購入時の残高、表示とボタンの一致を検証する。DBと時刻はテスト用に置き換える。

## 過去の資料

[2026年9月のリファクタリング案](idle-game-refactoring-2026-09-30.md) と [旧ゲーム仕様書](../idle-game/idle.md) は当時の設計や経緯をたどるための資料。現在の挙動や数値は上記の実装・設定・テストで確認する。
