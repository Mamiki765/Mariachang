// utils/arcRates.mjs の純粋関数をテストする（HTTP・DB・Discordは使わない）
import test from "node:test";
import assert from "node:assert/strict";
import {
  ARC_RESOURCES,
  arcBusinessDate,
  buildRateChartConfig,
  buildRateDigest,
  findArcResource,
  formatChange,
  pickMovers,
  rateRatios,
  baseValue,
} from "../utils/arcRates.mjs";

test("資源マスタは34種類でIDが重複しない", () => {
  assert.equal(ARC_RESOURCES.length, 34);
  assert.equal(new Set(ARC_RESOURCES.map((r) => r.id)).size, 34);
});

test("名前・ID・部分一致で資源を探せる", () => {
  assert.equal(findArcResource("1").name, "木材");
  assert.equal(findArcResource("石材").id, "2");
  assert.equal(findArcResource("レアメタル").name, "深海レアメタル");
  assert.equal(findArcResource("存在しない"), null);
});

test("前日比は売却レートの増減率を矢印つきで返す", () => {
  assert.equal(formatChange(1173, 1312), "↓10.6%");
  assert.equal(formatChange(1042, 1012), "↑3.0%");
  assert.equal(formatChange(1000, 1000), "→0.0%");
  assert.equal(formatChange(1000, undefined), "");
});

test("ロスアカの日付は朝8時(JST)で切り替わる", () => {
  assert.equal(arcBusinessDate(new Date("2026-12-08T22:59:00Z")), "2026-12-08"); // 12/9 7:59 JST
  assert.equal(arcBusinessDate(new Date("2026-12-08T23:00:00Z")), "2026-12-09"); // 12/9 8:00 JST
});

test("朝の投稿本文は公式順・基準値中心・前日比は基準値で", () => {
  const today = [
    { resource_id: "2", name: "石材", sell_rate: 1042, buy_rate: 1935 },
    {
      resource_id: "1",
      name: "木材",
      market_price: 1677,
      sell_rate: 1173,
      buy_rate: 2180,
    },
  ];
  const prev = [
    { resource_id: "1", market_price: 1874, sell_rate: 1312, buy_rate: 2436 },
  ];
  const lines = buildRateDigest(today, prev).split("\n");
  assert.equal(lines[0], "**基本資源**");
  assert.equal(lines[1], "木材　基準 `1.677`（売1.173／買2.180）　↓10.5%");
  assert.equal(lines[2], "石材　売 `1.042`／買 `1.935`");
});

test("売買の係数は基準値から逆算する（係数変更に追従）", () => {
  assert.deepEqual(
    rateRatios({ market_price: 1677, sell_rate: 1173, buy_rate: 2180 }),
    { sell: 0.7, buy: 1.3 }
  );
  assert.deepEqual(
    rateRatios({ market_price: 1000, sell_rate: 800, buy_rate: 1200 }),
    { sell: 0.8, buy: 1.2 }
  );
  assert.equal(rateRatios({ sell_rate: 1 }), null);
  assert.equal(baseValue({ market_price: null, sell_rate: 700 }), 700);
});

test("値上がり・値下がりの上位を拾う", () => {
  const today = [
    { resource_id: "1", name: "木材", sell_rate: 900 },
    { resource_id: "2", name: "石材", sell_rate: 1100 },
  ];
  const prev = [
    { resource_id: "1", sell_rate: 1000 },
    { resource_id: "2", sell_rate: 1000 },
  ];
  const { up, down } = pickMovers(today, prev);
  assert.deepEqual(
    up.map((m) => m.name),
    ["石材"]
  );
  assert.deepEqual(
    down.map((m) => m.name),
    ["木材"]
  );
});

test("グラフ設定は日付ラベルと基準・売買の線を持つ", () => {
  const rows = [
    {
      rate_date: "2026-12-06",
      market_price: 1482,
      sell_rate: 1038,
      buy_rate: 1927,
    },
    {
      rate_date: "2026-12-07",
      market_price: null,
      sell_rate: 1312,
      buy_rate: 2437,
    },
  ];
  const all = buildRateChartConfig("木材", rows, "all");
  assert.deepEqual(all.data.labels, ["12/06", "12/07"]);
  assert.deepEqual(
    all.data.datasets.map((d) => d.label),
    ["基準", "売却", "購入"]
  );
  assert.deepEqual(all.data.datasets[0].data, [1.482, null]);
  assert.deepEqual(all.data.datasets[1].data, [1.038, 1.312]);
  assert.equal(
    buildRateChartConfig("木材", rows, "sell").data.datasets.length,
    1
  );
});
