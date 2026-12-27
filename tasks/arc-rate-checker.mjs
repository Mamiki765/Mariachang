// tasks/arc-rate-checker.mjs
// ロスアカ A.R.C.（領地）の資源レートを1日1回取得して保存し、rev2chに投稿する。
// レートは全拠点共通で、拠点詳細（GetTerritoryDetail）はログイン不要で読める。

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { EmbedBuilder } from "discord.js";
import { Op } from "sequelize";
import config from "../config.mjs";
import { postRev2Graphql } from "../utils/rev2Graphql.mjs";
import { getSupabaseClient } from "../utils/supabaseClient.mjs";
import { singleFlightTask } from "../utils/singleFlightTask.mjs";
import { ArcResourceRate } from "../models/database.mjs";
import {
  arcBusinessDate,
  rateRatios,
  buildRateDigest,
  pickMovers,
} from "../utils/arcRates.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ratesQuery = fs.readFileSync(
  path.join(__dirname, "graphql", "getTerritoryRates.graphql"),
  "utf8"
);
const TASK_NAME = "arc-rate-checker";

/** 公開APIから今日のレートを取る */
export async function fetchArcRates() {
  const territoryId = config.arcRate.territoryId;
  const response = await postRev2Graphql(
    {
      operationName: "GetTerritoryDetail",
      variables: { id: territoryId },
      query: ratesQuery,
    },
    {
      headers: {
        "Content-Type": "application/json",
        Referer: `https://rev2.reversion.jp/territory/trt${territoryId}`,
      },
    }
  );
  const resources = response.data?.data?.rev2GetTerritoryDetail?.resources;
  if (!Array.isArray(resources) || resources.length === 0) {
    throw new Error("資源レートが取得できませんでした");
  }
  return resources.map((r) => ({
    resource_id: String(r.resource_id),
    name: r.name,
    sell_rate: Number(r.sell_rate),
    buy_rate: Number(r.buy_rate),
    market_price: r.market_price == null ? null : Number(r.market_price),
  }));
}

/** 指定日のレートを保存（同じ日は上書き） */
export async function saveArcRates(rateDate, rows) {
  await ArcResourceRate.bulkCreate(
    rows.map((r) => ({ ...r, rate_date: rateDate })),
    {
      updateOnDuplicate: [
        "name",
        "sell_rate",
        "buy_rate",
        "market_price",
        "updatedAt",
      ],
    }
  );
}

/** 指定日より前で一番新しい日のレートを取る（前日比用） */
async function loadPreviousRates(rateDate) {
  const latest = await ArcResourceRate.max("rate_date", {
    where: { rate_date: { [Op.lt]: rateDate } },
  });
  if (!latest) return { date: null, rows: [] };
  const rows = await ArcResourceRate.findAll({
    where: { rate_date: latest },
    raw: true,
  });
  return { date: latest, rows };
}

/** 朝の投稿用Embed */
export function buildArcRateEmbed(rateDate, rows, prev) {
  const { up, down } = pickMovers(rows, prev.rows);
  const fmt = (list) =>
    list
      .map((m) => `${m.name} ${m.pct > 0 ? "+" : ""}${m.pct.toFixed(1)}%`)
      .join("、") || "なし";
  const r = rateRatios(rows.find((x) => x.market_price) || {});
  const ratioText = r ? `・売買は基準×${r.sell}／×${r.buy}` : "";
  const embed = new EmbedBuilder()
    .setColor("#c08a3e")
    .setTitle(
      `🏗️ 本日の領地資源レート（${rateDate.slice(5).replace("-", "/")}）`
    )
    .setURL(
      `https://rev2.reversion.jp/territory/trt${config.arcRate.territoryId}`
    )
    .setDescription(buildRateDigest(rows, prev.rows).slice(0, 4000))
    .setFooter({
      text: `基準値（1個あたり）・％は${prev.date ? `${prev.date.slice(5).replace("-", "/")}` : "前回"}比${ratioText}｜/領地レート でグラフが見られますにゃ`,
    })
    .setTimestamp();
  if (prev.rows.length > 0) {
    embed.addFields(
      { name: "📈 値上がり", value: fmt(up), inline: true },
      { name: "📉 値下がり", value: fmt(down), inline: true }
    );
  }
  return embed;
}

/**
 * 1日1回（朝8:05以降）レートを取得・保存・投稿する。
 * @param {import('discord.js').Client} client
 * @param {boolean} [forceCheck=false] trueなら当日の実行済みチェックを飛ばす
 */
export const checkArcRates = singleFlightTask(runArcRateCheck);

async function runArcRateCheck(client, forceCheck = false) {
  try {
    const supabase = getSupabaseClient();
    // 公式の更新処理を待つため、8:05(JST)を日付の境目として扱う
    const rateDate = arcBusinessDate(new Date(), 5);
    if (!forceCheck) {
      const { data: taskLog, error } = await supabase
        .from("task_logs")
        .select("last_successful_run")
        .eq("task_name", TASK_NAME)
        .single();
      if (error && error.code !== "PGRST116") throw error;
      const lastRun = taskLog
        ? new Date(taskLog.last_successful_run)
        : new Date(0);
      if (Number.isFinite(lastRun.getTime()) && arcBusinessDate(lastRun, 5) === rateDate) {
        console.log(
          `[A.R.C.レート] ${rateDate} は投稿済みのためスキップします。`
        );
        return;
      }
    }

    let rows;
    try {
      rows = await fetchArcRates();
    } catch (error) {
      console.error(`[A.R.C.レート] 取得に失敗しました: ${error.message}`);
      return;
    }
    await saveArcRates(rateDate, rows);
    const prev = await loadPreviousRates(rateDate);

    const channel = await client.channels.fetch(config.rev2ch);
    await channel.send({ embeds: [buildArcRateEmbed(rateDate, rows, prev)] });

    const { error: taskLogError } = await supabase.from("task_logs").upsert({
      task_name: TASK_NAME,
      last_successful_run: new Date().toISOString(),
    });
    if (taskLogError) throw taskLogError;
    console.log(
      `[A.R.C.レート] ${rateDate} のレートを保存・投稿しました（${rows.length}件）。`
    );
  } catch (error) {
    console.error("[A.R.C.レート] 処理全体でエラーが発生しました:", error);
  }
}
