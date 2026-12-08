// utils/arcRates.mjs
// ロスアカ A.R.C.（領地）の資源レート用の小さな共通処理。
// HTTP・DB・Discordに触れない純粋関数だけを置く（テストしやすくするため）。

/** 公式の並び順（GetTerritoryDetail の resources と同じ順） */
export const ARC_RESOURCES = [
  { id: "1", name: "木材" },
  { id: "2", name: "石材" },
  { id: "5", name: "金属" },
  { id: "19", name: "繊維" },
  { id: "7", name: "水" },
  { id: "6", name: "情報" },
  { id: "10", name: "飲用水" },
  { id: "9", name: "固形栄養食" },
  { id: "4", name: "天然食料" },
  { id: "18", name: "高度栄養食品" },
  { id: "21", name: "嗜好品" },
  { id: "20", name: "天然嗜好食品" },
  { id: "26", name: "高級食材" },
  { id: "22", name: "希少嗜好品" },
  { id: "3", name: "木造建材" },
  { id: "15", name: "ガラス" },
  { id: "16", name: "コンクリート" },
  { id: "17", name: "ポリマー" },
  { id: "8", name: "金属建材" },
  { id: "11", name: "高度建材" },
  { id: "28", name: "精密部品" },
  { id: "29", name: "魔導合金" },
  { id: "30", name: "深海レアメタル" },
  { id: "31", name: "高純度結晶" },
  { id: "32", name: "変異生体素材" },
  { id: "33", name: "旧時代の電子部品" },
  { id: "13", name: "燃料" },
  { id: "12", name: "電力" },
  { id: "14", name: "魔力" },
  { id: "23", name: "医薬品" },
  { id: "24", name: "先端医薬品" },
  { id: "25", name: "エリクシル" },
  { id: "27", name: "軍事力" },
  { id: "34", name: "愛情" },
];

/** 毎朝の投稿で区切りを入れる位置（資源IDの直前で改行見出しを入れる） */
const SECTION_HEADERS = {
  1: "基本資源",
  10: "食料・嗜好品",
  3: "建材・部品",
  30: "希少素材",
  13: "エネルギー・その他",
};

const nameById = new Map(ARC_RESOURCES.map((r) => [r.id, r.name]));

/** 名前かIDから資源を探す（スラッシュコマンドの入力用） */
export function findArcResource(input) {
  if (!input) return null;
  const key = String(input).trim();
  return (
    ARC_RESOURCES.find((r) => r.id === key) ||
    ARC_RESOURCES.find((r) => r.name === key) ||
    ARC_RESOURCES.find((r) => r.name.includes(key)) ||
    null
  );
}

/** 1000個あたりの表示値 → 1個あたりの値（公式表示と同じ小数3桁） */
export function perUnit(value) {
  return (Number(value) / 1000).toFixed(3);
}

/** 前日比を「↑3.2%」の形にする。前日が無ければ空文字 */
export function formatChange(today, prev) {
  if (!prev || !Number.isFinite(prev) || prev === 0) return "";
  const diff = ((today - prev) / prev) * 100;
  if (Math.abs(diff) < 0.05) return "→0.0%";
  return `${diff > 0 ? "↑" : "↓"}${Math.abs(diff).toFixed(1)}%`;
}

/**
 * 毎朝投稿する本文を作る。
 * @param {{resource_id:string,sell_rate:number,buy_rate:number}[]} todayRows
 * @param {{resource_id:string,sell_rate:number,buy_rate:number}[]} prevRows 前日分（無ければ空配列）
 * @returns {string}
 */
export function buildRateDigest(todayRows, prevRows = []) {
  const prev = new Map(prevRows.map((r) => [String(r.resource_id), r]));
  const byId = new Map(todayRows.map((r) => [String(r.resource_id), r]));
  const lines = [];
  // 公式順に並べ、未知の資源（追加された新資源）は末尾に回す
  const ordered = [
    ...ARC_RESOURCES.map((r) => r.id).filter((id) => byId.has(id)),
    ...[...byId.keys()].filter((id) => !nameById.has(id)),
  ];
  for (const id of ordered) {
    const row = byId.get(id);
    if (SECTION_HEADERS[id]) lines.push(`**${SECTION_HEADERS[id]}**`);
    const name = row.name || nameById.get(id) || `#${id}`;
    const change = formatChange(row.sell_rate, prev.get(id)?.sell_rate);
    lines.push(
      `${name}　売 \`${perUnit(row.sell_rate)}\`／買 \`${perUnit(row.buy_rate)}\`${change ? `　${change}` : ""}`
    );
  }
  return lines.join("\n");
}

/** 前日比の上げ下げトップを返す（見出し用） */
export function pickMovers(todayRows, prevRows = [], count = 3) {
  const prev = new Map(prevRows.map((r) => [String(r.resource_id), r]));
  const moves = todayRows
    .map((r) => {
      const p = prev.get(String(r.resource_id))?.sell_rate;
      if (!p) return null;
      return {
        name: r.name || nameById.get(String(r.resource_id)),
        pct: ((r.sell_rate - p) / p) * 100,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.pct - a.pct);
  return {
    up: moves.filter((m) => m.pct > 0).slice(0, count),
    down: moves
      .filter((m) => m.pct < 0)
      .slice(-count)
      .reverse(),
  };
}

/**
 * QuickChart（Chart.js v2互換）に渡す折れ線グラフ設定を作る。
 * @param {string} resourceName
 * @param {{rate_date:string,sell_rate:number,buy_rate:number}[]} rows 日付昇順
 * @param {"sell"|"buy"|"both"} mode
 */
export function buildRateChartConfig(resourceName, rows, mode = "both") {
  const labels = rows.map((r) => r.rate_date.slice(5).replace("-", "/"));
  const datasets = [];
  if (mode !== "buy") {
    datasets.push({
      label: "売却",
      data: rows.map((r) => Number(perUnit(r.sell_rate))),
      borderColor: "#2a9d8f",
      backgroundColor: "rgba(42,157,143,0.15)",
      fill: false,
      lineTension: 0,
      pointRadius: 3,
    });
  }
  if (mode !== "sell") {
    datasets.push({
      label: "購入",
      data: rows.map((r) => Number(perUnit(r.buy_rate))),
      borderColor: "#e76f51",
      backgroundColor: "rgba(231,111,81,0.15)",
      fill: false,
      lineTension: 0,
      pointRadius: 3,
    });
  }
  return {
    type: "line",
    data: { labels, datasets },
    options: {
      title: { display: true, text: `${resourceName} のレート（1個あたり）` },
      legend: { position: "bottom" },
      scales: { yAxes: [{ ticks: { beginAtZero: false } }] },
    },
  };
}

/** 「今日のロスアカ日付」（朝8時切り替え、JST）を YYYY-MM-DD で返す */
export function arcBusinessDate(now = new Date()) {
  // JSTに寄せてから8時間引くと、8:00を日付の境目にできる
  const jst = new Date(now.getTime() + 9 * 3600_000 - 8 * 3600_000);
  return jst.toISOString().slice(0, 10);
}
