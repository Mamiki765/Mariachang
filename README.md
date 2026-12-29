# Mariachang Bot

「神谷マリアにゃ！マリアは雨宿りサーバーで動いているPBWプレイヤーの皆さんをサポートするBOTですにゃ」
このBotは、[EOi(@exteoi)様](https://note.com/exteoi/n/n0ea64e258797)が作成された `minipotato-bot` の雛形を元に、Rika Amamiya(@tw_e35140)が大幅な改修を加えて開発したものです。
素晴らしい雛形を公開してくださったEOi様に、心から感謝いたします。

## 開発を始めるとき

- [テストの実行と選び方](docs/testing.md) に、Node.js 24.x での準備、PR の検証手順、変更箇所ごとのテストをまとめています。Bot を起動せずに確認できます。
- [放置ゲームの開発ガイド](docs/idle-game.md) から、`/idle` の画面、進行計算、購入処理、定期更新をたどれます。

## スラッシュコマンドの登録

[環境変数の例](.env.example) を参照してください。`npm start` はプロセスの環境変数を使います。`npm run startenv`（[Docker の既定起動](Dockerfile)）では、作業ディレクトリに `.env` ファイルも必要です。

[起動処理](main.mjs) と [設定](config.mjs) では `NODE_ENV` の判定が異なります。未設定でも起動時にコマンド登録が走るため、起動前に接続先を確認してください。

| `NODE_ENV` | 起動時の自動登録 | 登録時にデバッグコマンドを含める |
| --- | --- | --- |
| `production` | なし | いいえ |
| `development` | あり | はい |
| 未設定・その他 | あり | いいえ |

手動登録は Discord 上のコマンド一覧を一括で置き換えます。`TOKEN` と `APPLICATION_ID` の対象、ギルド限定コマンドの登録先 `GUILD_IDS`（カンマ区切り）を確認してください。

現行の `npm run register:commands` は [regist-commands.mjs](regist-commands.mjs) を読み込むだけで、登録関数を呼び出しません。稼働中の `mariachang` コンテナで `.env` を使って手動登録する場合は、次のように関数を明示的に呼び出します。

```sh
docker exec mariachang node --env-file=.env --input-type=module -e 'import register from "./regist-commands.mjs"; await register()'
```

読み込みに失敗したコマンドはスキップされ、登録中の例外もログに記録されます。終了コードだけで成功を判断せず、読み込んだ件数とエラーログを確認してください。

## 箱庭の実績連携（Draft）

箱庭側で条件を判定し、Maria の [実績受信処理](utils/hakoniwaAchievements.mjs) に `POST /internal/hakoniwa/achievement` を送ります。対象は実績151「島の秘書」です。`/hakoniwa` で解除する実績150「島主」とは別です。

- Maria の `HAKONIWA_LINK_SECRET` と箱庭の `MARIA_ACHIEVEMENTS_TOKEN` に同じ専用の秘密値を設定します。Bot のトークンや DB の認証情報は流用しません。
- 同じ Docker ネットワーク内でサービス名が `mariachang` なら、箱庭の `MARIA_ACHIEVEMENTS_URL` は `http://mariachang:3000/internal/hakoniwa/achievement` です。送信側の環境変数や cron の設定は[箱庭の運用文書](https://github.com/Mamiki765/hakoniwa-world/blob/main/docs/operations/turn-cron.md)の「Maria achievement sync」を参照してください。
- Bearer 認証を使い、JSON の `discord_user_id` に17〜20桁の数字の文字列、`achievement_key` に `island_secretary` を指定します。

`accepted: true` は受付完了を表します。通常の実績と同じ[実績キャッシュ](utils/achievements.mjs)を使い、初回の同時読み込みを共有します。変更分を毎分まとめて DB に保存するため、保存前の強制終了で未保存分を失う可能性があります。取得済みの実績を再送しても通知は繰り返しません。

本番設定では、雨宿りのメンバー一覧を起動時に取得し、以後は Discord.js が加入・退出に応じて更新するキャッシュで通知先を判定します。非所属者や退会者、一覧の取得前・取得失敗時も実績は保存し、通知を抑止します。この判定は通常・隠し実績にも適用されます。

## アセット保存について

画像アセット（ロールプレイ用アイコン、スタンプ）は [localStorage.mjs](utils/localStorage.mjs) を通じて OCI サーバー上のローカルディレクトリに保存されます。

- 保存先: `/srv/bot-assets`
- 公開URL: `https://assets.pbwlove.com`

主な保存先は次のとおりです。

- ロールプレイ用アイコン: `/srv/bot-assets/icons`
- スタンプ: `/srv/bot-assets/stickers`

これらのファイルは Docker のボリュームマウントで永続化されており、`mariachang` コンテナと `assets` コンテナの両方から参照されます。

### 必要な環境変数

```env
ASSETS_ROOT=/srv/bot-assets
ASSETS_BASE_URL=https://assets.pbwlove.com
```

### 注意事項

* ローカル開発環境でアイコンやスタンプのアップロードを試す場合、`ASSETS_ROOT` の保存先と配信環境が一致していないと、アップロード後のURLが正しく見えないことがあります。
* 本番環境では `assets.pbwlove.com` が Nginx Proxy Manager 経由で `assets` コンテナに接続されています。

## Supabase-js (RPC/API) 管理下のテーブル

これらのテーブルはSequelizeの管理外です。マイグレーションは手動またはSupabaseのSQL Editorで行う必要があります。

### `booster_status`

サーバーブースターのロールを現在持っているユーザーのリスト。

| カラム名     | 型            | 説明                         |
| :----------- | :------------ | :--------------------------- |
| `user_id`    | `TEXT`        | DiscordのユーザーID (主キー) |
| `guild_id`   | `TEXT`        | サーバーのID (主キー)        |
| `boosted_at` | `TIMESTAMPTZ` | Botが最後に確認した日時      |

### `task_logs`

定期実行タスクの最終成功日時を記録するテーブル。

| カラム名              | 型            | 説明                        |
| :-------------------- | :------------ | :-------------------------- |
| `task_name`           | `TEXT`        | タスクの一意な名前 (主キー) |
| `last_successful_run` | `TIMESTAMPTZ` | タスクが最後に成功した日時  |

### `app_config`

アプリケーション全体で共有する設定値やメタデータを格納するKey-Valueテーブル。

| カラム名      | 型            | 説明                                        |
| :------------ | :------------ | :------------------------------------------ |
| `key`         | `TEXT`        | 一意のキー名 (主キー)                       |
| `value`       | `JSONB`       | 設定値 (文字列、数値、JSONオブジェクトなど) |
| `description` | `TEXT`        | この設定が何のためのものかの説明            |
| `updated_at`  | `TIMESTAMPTZ` | 最終更新日時                                |

### `notified_rss_items`

RSS監視タスク(`rss-watcher.mjs`)が通知した投稿のURLを記録するテーブル。投稿の重複通知を防ぐために使用されます。テーブル内の古いデータ(3日以上経過)は、Supabaseの`pg_cron`によって毎日自動的に削除されます。

| カラム名     | 型            | 説明                                |
| :----------- | :------------ | :---------------------------------- |
| `url`        | `TEXT`        | 通知済みの投稿URL (主キー)          |
| `created_at` | `TIMESTAMPTZ` | レコードの作成日時 (自動削除の基準) |

## ライセンス

このプロジェクトは、MITライセンスの下で公開されています。
詳細は`LICENSE`ファイルをご覧ください。

### アセット (Assets)

- **ヨーロピアンルーレット盤面画像**
  - **作品名:** [European roulette.svg](https://commons.wikimedia.org/wiki/File:European_roulette.svg)
  - **作者:** [Solen Feyissa](https://commons.wikimedia.org/wiki/User:Solen_f)
  - **ライセンス:** [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.ja)

## 開発者

あまみやりか(@tw_e35140)
