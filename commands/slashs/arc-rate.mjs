// commands/slashs/arc-rate.mjs
// ロスアカ A.R.C.（領地）資源レートの推移を折れ線グラフで見るコマンド。
// グラフ画像は QuickChart に描かせて、Bot側では画像を受け取って添付するだけ（軽量）。
import {
  SlashCommandBuilder,
  EmbedBuilder,
  AttachmentBuilder,
} from "discord.js";
import axios from "axios";
import { Op } from "sequelize";
import { ArcResourceRate } from "../../models/database.mjs";
import {
  ARC_RESOURCES,
  findArcResource,
  buildRateChartConfig,
  formatChange,
  perUnit,
  baseValue,
  rateRatios,
} from "../../utils/arcRates.mjs";

export const help = {
  category: "slash",
  description: "ロスアカの領地（A.R.C.）資源レートの推移をグラフで表示します。",
  notes:
    "資源名は入力すると候補が出ます（省略で木材）。日数は3〜90日（省略で30日）。データは毎朝8:10に記録しています。",
};

export const data = new SlashCommandBuilder()
  .setName("arc-rate")
  .setNameLocalizations({ ja: "領地レート" })
  .setDescription("A.R.C.（領地）の資源レートの推移をグラフで表示します。")
  .addStringOption((option) =>
    option
      .setName("resource")
      .setNameLocalizations({ ja: "資源" })
      .setDescription("資源名（省略で木材）")
      .setRequired(false)
      .setAutocomplete(true)
  )
  .addIntegerOption((option) =>
    option
      .setName("days")
      .setNameLocalizations({ ja: "日数" })
      .setDescription("何日分さかのぼるか（3〜90、省略で30）")
      .setRequired(false)
      .setMinValue(3)
      .setMaxValue(90)
  )
  .addStringOption((option) =>
    option
      .setName("type")
      .setNameLocalizations({ ja: "種類" })
      .setDescription("表示する線（省略で基準・売却・購入の3本）")
      .setRequired(false)
      .addChoices(
        { name: "全部", value: "all" },
        { name: "基準", value: "base" },
        { name: "売却", value: "sell" },
        { name: "購入", value: "buy" }
      )
  );

export async function autocomplete(interaction) {
  const focused = String(interaction.options.getFocused() || "").trim();
  const choices = ARC_RESOURCES.filter(
    (r) => !focused || r.name.includes(focused)
  )
    .slice(0, 25)
    .map((r) => ({ name: r.name, value: r.id }));
  await interaction.respond(choices);
}

export async function execute(interaction) {
  const resource = findArcResource(
    interaction.options.getString("resource") || "1"
  );
  if (!resource) {
    await interaction.reply({
      content: "その資源は見つかりませんでしたにゃ。候補から選んでください。",
      ephemeral: true,
    });
    return;
  }
  const days = interaction.options.getInteger("days") || 30;
  const mode = interaction.options.getString("type") || "all";
  await interaction.deferReply();

  try {
    const since = new Date(Date.now() - days * 86400_000)
      .toISOString()
      .slice(0, 10);
    const rows = await ArcResourceRate.findAll({
      where: { resource_id: resource.id, rate_date: { [Op.gte]: since } },
      order: [["rate_date", "ASC"]],
      raw: true,
    });
    if (rows.length === 0) {
      await interaction.editReply(
        `${resource.name}のレートはまだ記録がありませんにゃ。`
      );
      return;
    }

    const latest = rows.at(-1);
    const prev = rows.at(-2);
    const ratios = rateRatios(latest);
    const embed = new EmbedBuilder()
      .setColor("#c08a3e")
      .setTitle(`🏗️ ${resource.name} のレート推移`)
      .setDescription(
        `最新（${latest.rate_date.slice(5).replace("-", "/")}）: ` +
          (latest.market_price != null
            ? `基準 \`${perUnit(latest.market_price)}\`（売${perUnit(latest.sell_rate)}／買${perUnit(latest.buy_rate)}）`
            : `売 \`${perUnit(latest.sell_rate)}\`／買 \`${perUnit(latest.buy_rate)}\``) +
          (prev
            ? `　${formatChange(baseValue(latest), baseValue(prev))}`
            : "") +
          (ratios ? `\n売買は基準の ×${ratios.sell}／×${ratios.buy}` : "")
      )
      .setFooter({ text: `${rows.length}日分・1個あたり` });

    if (rows.length < 2) {
      await interaction.editReply({ embeds: [embed] });
      return;
    }

    const { data: png } = await axios.post(
      "https://quickchart.io/chart",
      {
        version: "2",
        backgroundColor: "white",
        width: 800,
        height: 400,
        format: "png",
        chart: buildRateChartConfig(resource.name, rows, mode),
      },
      { responseType: "arraybuffer", timeout: 15_000 }
    );
    const file = new AttachmentBuilder(Buffer.from(png), {
      name: "arc-rate.png",
    });
    embed.setImage("attachment://arc-rate.png");
    await interaction.editReply({ embeds: [embed], files: [file] });
  } catch (error) {
    console.error("[A.R.C.レート] グラフ作成に失敗しました:", error);
    await interaction.editReply(
      "グラフを作れませんでしたにゃ。しばらくしてからもう一度試してください。"
    );
  }
}
