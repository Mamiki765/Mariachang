// handlers/guildMemberUpdate.mjs

import { Events } from "discord.js";
import { recordBoosterRoleChange } from "../tasks/booster-sync.mjs";
import config from "../config.mjs";

export default {
  name: Events.GuildMemberUpdate,
  async execute(oldMember, newMember) {
    // configで定義されているサーバーかチェック
    const boosterRoleId =
      config.chatBonus.booster_coin.roles[newMember.guild.id];
    if (!boosterRoleId) return;

    const oldHasRole = oldMember.roles.cache.has(boosterRoleId);
    const newHasRole = newMember.roles.cache.has(boosterRoleId);

    // ブースト開始
    if (!oldHasRole && newHasRole) {
      console.log(
        `[BOOSTER] ${newMember.user.tag} started boosting in ${newMember.guild.name}.`
      );
      try {
        await recordBoosterRoleChange(newMember.id, newMember.guild.id, true);
      } catch (error) {
        console.error("[BOOSTER] Error adding booster:", error);
      }
    }
    // ブースト終了
    else if (oldHasRole && !newHasRole) {
      console.log(
        `[BOOSTER] ${newMember.user.tag} stopped boosting in ${newMember.guild.name}.`
      );
      try {
        await recordBoosterRoleChange(newMember.id, newMember.guild.id, false);
      } catch (error) {
        console.error("[BOOSTER] Error removing booster:", error);
      }
    }
  },
};
