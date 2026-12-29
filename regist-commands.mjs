// regist-commands.mjs
import fs from "fs";
import path from "path";
import { REST, Routes } from "discord.js";
import config from "./config.mjs";

// commands/<フォルダ>/*.mjs の data を登録する。登録手順は README.md を参照。
// export const scope = "guild" は GUILD_IDS の各サーバー、"debug" は開発時だけ同じ登録先。
// それ以外（未指定を含む）はグローバル登録になる。
const guildCommands = [];
const globalCommands = [];
const debugCommands = [];

// 'commands' フォルダ配下の全てのサブフォルダを動的に探索します
const foldersPath = path.join(process.cwd(), "commands");
const commandFolders = fs.readdirSync(foldersPath);

export default async () => {
  console.log("[INIT] コマンドの読み込みを開始します...");

  for (const folder of commandFolders) {
    const commandsPath = path.join(foldersPath, folder);
    const commandFiles = fs
      .readdirSync(commandsPath)
      .filter((file) => file.endsWith(".mjs"));

    for (const file of commandFiles) {
      const filePath = path.join(commandsPath, file);
      try {
        const module = await import(`file://${filePath}`);
        if (!module.data) {
          console.warn(
            `[WARN] ${file} に 'data' がエクスポートされていません。コマンドとして扱わず、スキップします。`
          );
          continue;
        }

        if (module.scope === "guild") {
          guildCommands.push(module.data.toJSON());
        } else if (module.scope === "debug") {
          debugCommands.push(module.data.toJSON());
        } else {
          globalCommands.push(module.data.toJSON());
        }
      } catch (error) {
        console.error(
          `[ERROR] コマンドファイル ${file} の読み込みに失敗しました:`,
          error
        );
      }
    }
  }

  console.log(
    `[INIT] ${globalCommands.length}個のグローバルコマンドと${guildCommands.length}個のギルドコマンド、${debugCommands.length}個のデバッグコマンドを読み込みました。`
  );

  const rest = new REST().setToken(process.env.TOKEN);

  try {

    // ステップ1: ギルドに登録する最終的なコマンドリストを作成する
    // まず、通常のギルドコマンドをリストの基礎とする
    let finalGuildCommands = [...guildCommands];

    // ステップ2: 開発環境の場合のみ、デバッグコマンドをリストに追加する
    if (!config.isProduction && debugCommands.length > 0) {
      // 開発環境かつ、デバッグコマンドが1つ以上ある場合
      finalGuildCommands.push(...debugCommands); // スプレッド構文でdebugCommandsの全要素を追加
      console.log(
        `[INFO] [DEV MODE] ${debugCommands.length}個のデバッグコマンドをギルドコマンドのリストに追加しました。`
      );
    } else if (debugCommands.length > 0) {
      // 本番環境の場合
      console.log(
        `[INFO] [PROD MODE] ${debugCommands.length}個のデバッグコマンドは本番環境のため登録をスキップしました。`
      );
    }

    // ステップ3: 統合されたリストを使って、ギルドコマンドを一括で登録する
    if (finalGuildCommands.length > 0) {
      if (!process.env.GUILD_IDS) {
        console.error(
          "[ERROR] ギルドコマンドが存在しますが、.envにGUILD_IDSが設定されていません。登録をスキップします。"
        );
      } else {
        const guildIds = process.env.GUILD_IDS.split(",").map((id) =>
          id.trim()
        );
        console.log(
          `[INIT] 合計${finalGuildCommands.length}個のギルドコマンドを、${guildIds.length}個のサーバーに登録します...`
        );

        // Promise.allで、全サーバーへの登録を並列実行
        await Promise.all(
          guildIds.map((guildId) =>
            rest.put(
              Routes.applicationGuildCommands(
                process.env.APPLICATION_ID,
                guildId
              ),
              { body: finalGuildCommands } // ★★★ 統合された最終リストを使用 ★★★
            )
          )
        );
        console.log(
          "[SUCCESS] 全ての指定サーバーへのギルドコマンド登録が完了しました。"
        );
      }
    }

    // === グローバルコマンドの登録処理 === 
    if (globalCommands.length > 0) {
      console.log(
        `[INIT] ${globalCommands.length}個のコマンドをグローバルに登録します...`
      );
      await rest.put(Routes.applicationCommands(process.env.APPLICATION_ID), {
        body: globalCommands,
      });
      console.log("[SUCCESS] グローバルコマンドの登録が完了しました。");
    }

    console.log("[SUCCESS] 全てのコマンド登録処理が正常に完了しました。");
  } catch (error) {
    console.error(
      "[FATAL] Discordへのコマンド登録中に致命的なエラーが発生しました:",
      error
    );
  }
};