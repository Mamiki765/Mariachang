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
 * 比較に使う値。基準値（market_price）があればそれ、無ければ売却レート。
 * 売買レートは基準値×係数（いまは0.7/1.3）なので、係数が変わっても基準値なら素直に比べられる。
 */
export function baseValue(row) {
  if (!row) return null;
  const mp = row.market_price;
  return mp != null && Number(mp) > 0 ? Number(mp) : Number(row.sell_rate);
}

/** 売買レートが基準値の何倍か（例: 0.7 / 1.3）。基準値が無ければnull */
export function rateRatios(row) {
  const mp = Number(row?.market_price);
  if (!mp) return null;
  return {
    sell: Math.round((row.sell_rate / mp) * 100) / 100,
    buy: Math.round((row.buy_rate / mp) * 100) / 100,
  };
}

/**
 * 毎朝投稿する本文を作る。
 * @param {{resource_id:string,market_price?:number,sell_rate:number,buy_rate:number}[]} todayRows
 * @param {{resource_id:string,market_price?:number,sell_rate:number,buy_rate:number}[]} prevRows 前日分（無ければ空配列）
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
    const change = formatChange(baseValue(row), baseValue(prev.get(id)));
    const head =
      row.market_price != null
        ? `基準 \`${perUnit(row.market_price)}\`（売${perUnit(row.sell_rate)}／買${perUnit(row.buy_rate)}）`
        : `売 \`${perUnit(row.sell_rate)}\`／買 \`${perUnit(row.buy_rate)}\``;
    lines.push(`${name}　${head}${change ? `　${change}` : ""}`);
  }
  return lines.join("\n");
}

/** 前日比の上げ下げトップを返す（見出し用・基準値で比較） */
export function pickMovers(todayRows, prevRows = [], count = 3) {
  const prev = new Map(prevRows.map((r) => [String(r.resource_id), r]));
  const moves = todayRows
    .map((r) => {
      const p = baseValue(prev.get(String(r.resource_id)));
      if (!p) return null;
      return {
        name: r.name || nameById.get(String(r.resource_id)),
        pct: ((baseValue(r) - p) / p) * 100,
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

const LINE_STYLES = {
  base: { label: "基準", key: "market_price", color: "#264653", width: 3 },
  sell: { label: "売却", key: "sell_rate", color: "#2a9d8f", width: 2 },
  buy: { label: "購入", key: "buy_rate", color: "#e76f51", width: 2 },
};
const MODE_LINES = {
  all: ["base", "sell", "buy"],
  base: ["base"],
  sell: ["sell"],
  buy: ["buy"],
};

/**
 * QuickChart（Chart.js v2互換）に渡す折れ線グラフ設定を作る。
 * @param {string} resourceName
 * @param {{rate_date:string,market_price?:number,sell_rate:number,buy_rate:number}[]} rows 日付昇順
 * @param {"all"|"base"|"sell"|"buy"} mode
 */
export function buildRateChartConfig(resourceName, rows, mode = "all") {
  const labels = rows.map((r) => r.rate_date.slice(5).replace("-", "/"));
  const datasets = (MODE_LINES[mode] || MODE_LINES.all).map((kind) => {
    const style = LINE_STYLES[kind];
    return {
      label: style.label,
      data: rows.map((r) =>
        r[style.key] == null ? null : Number(perUnit(r[style.key]))
      ),
      borderColor: style.color,
      borderWidth: style.width,
      fill: false,
      lineTension: 0,
      pointRadius: 3,
      spanGaps: true,
    };
  });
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
