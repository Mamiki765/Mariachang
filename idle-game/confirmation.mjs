import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} from "discord.js";

/**
 * @typedef {object} ConfirmationButton
 * @property {string} id
 * @property {string} label
 * @property {import("discord.js").ButtonStyle} [style]
 * @property {string} [emoji]
 */

function buildButton({ id, label, style, emoji }, defaultStyle) {
  const button = new ButtonBuilder()
    .setCustomId(id)
    .setLabel(label)
    .setStyle(style ?? defaultStyle);
  if (emoji) button.setEmoji(emoji);
  return button;
}

/**
 * 本人だけに確認を送る。wait() は確定時に deferUpdate して true を、
 * キャンセル時にボタンを消して false を返す。
 * 送信失敗と応答待ちの失敗を各ハンドラーで別々に扱えるようにする。
 * 親コレクターの停止と画面の再描画は呼び出し側で判断する。
 * @param {import("discord.js").ButtonInteraction} interaction
 * @param {object} options
 * @param {string} options.content
 * @param {ConfirmationButton} options.confirm
 * @param {ConfirmationButton} options.cancel
 * @param {string} options.cancelMessage
 */
export async function sendConfirmation(
  interaction,
  { content, confirm, cancel, cancelMessage }
) {
  const row = new ActionRowBuilder().addComponents(
    buildButton(confirm, ButtonStyle.Danger),
    buildButton(cancel, ButtonStyle.Secondary)
  );
  const message = await interaction.followUp({
    content,
    components: [row],
    flags: MessageFlags.Ephemeral,
    fetchReply: true,
  });

  /** @type {import("discord.js").ButtonInteraction | undefined} */
  let response;
  return {
    message,
    // プレステージでは update / deferUpdate の失敗時もボタンの応答先を使う。
    get response() {
      return response;
    },
    async wait() {
      response = await message.awaitMessageComponent({
        filter: (i) => i.user.id === interaction.user.id,
        time: 60_000,
      });
      if (response.customId === cancel.id) {
        await response.update({ content: cancelMessage, components: [] });
        return false;
      }
      await response.deferUpdate();
      return true;
    },
  };
}
