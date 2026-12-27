// ブースターロールの実体はDiscord、DBはその控え。
// 起動時同期とイベントによる増減を同一ギルド内で直列化する。
import config from "../config.mjs";
import { getSupabaseClient } from "../utils/supabaseClient.mjs";

const guildTasks = new Map();
const PAGE_SIZE = 500;
const WRITE_BATCH_SIZE = 100;

function runGuildTask(guildId, task) {
  const previous = guildTasks.get(guildId) ?? Promise.resolve();
  const result = previous.catch(() => undefined).then(task);
  const queued = result.finally(() => {
    if (guildTasks.get(guildId) === queued) guildTasks.delete(guildId);
  });
  guildTasks.set(guildId, queued);
  return queued;
}

async function existingBoosters(supabase, guildId) {
  const userIds = new Set();
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("booster_status")
      .select("user_id")
      .eq("guild_id", guildId)
      .order("user_id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Booster rows unavailable.");
    for (const row of data) userIds.add(row.user_id);
    if (data.length < PAGE_SIZE) return userIds;
  }
}

function* batches(items) {
  for (let i = 0; i < items.length; i += WRITE_BATCH_SIZE) {
    yield items.slice(i, i + WRITE_BATCH_SIZE);
  }
}

async function reconcileGuild(client, guildId, roleId) {
  const guild = await client.guilds.fetch(guildId);
  if (!guild || !(await guild.roles.fetch(roleId))) throw new Error("Booster guild or role unavailable.");
  const members = await guild.members.fetch();
  if (!members || (Number.isInteger(guild.memberCount) && members.size < guild.memberCount)) {
    throw new Error("Booster member snapshot incomplete.");
  }

  const desired = new Set([...members.values()]
    .filter(member => member.roles.cache.has(roleId))
    .map(member => member.id));
  const supabase = getSupabaseClient();
  const existing = await existingBoosters(supabase, guildId);
  const confirmedAt = new Date().toISOString();
  const rows = [...desired].map(user_id => ({
    user_id,
    guild_id: guildId,
    boosted_at: confirmedAt,
  }));

  // 先に確認できたブースターを保存。取得・保存に失敗したギルドの行は消さない。
  for (const group of batches(rows)) {
    const { error } = await supabase.from("booster_status").upsert(group);
    if (error) throw error;
  }

  const removed = [...existing].filter(userId => !desired.has(userId));
  for (const group of batches(removed)) {
    const { error } = await supabase.from("booster_status").delete()
      .eq("guild_id", guildId).in("user_id", group);
    if (error) throw error;
  }
  console.log(`[BOOSTER] Synchronized ${rows.length} boosters in guild ${guildId}.`);
}

export async function synchronizeBoosters(client) {
  console.log("[BOOSTER] Synchronizing booster roles...");
  for (const [guildId, roleId] of Object.entries(config.chatBonus.booster_coin.roles)) {
    try {
      await runGuildTask(guildId, () => reconcileGuild(client, guildId, roleId));
    } catch (error) {
      console.error(`[BOOSTER] Synchronization failed in guild ${guildId}:`, error);
    }
  }
}

export async function recordBoosterRoleChange(userId, guildId, isBooster) {
  return runGuildTask(guildId, async () => {
    const supabase = getSupabaseClient();
    const row = { user_id: userId, guild_id: guildId };
    if (isBooster) {
      const { error } = await supabase.from("booster_status")
        .upsert({ ...row, boosted_at: new Date().toISOString() });
      if (error) throw error;
    } else {
      const { error } = await supabase.from("booster_status").delete().match(row);
      if (error) throw error;
    }
  });
}
