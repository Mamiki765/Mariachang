import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createContext, SourceTextModule, SyntheticModule } from "node:vm";

const deferred = () => { let resolve; const promise = new Promise(ok => { resolve = ok; }); return { promise, resolve }; };
const member = (id, role) => ({ id, roles: { cache: new Set(role ? [role] : []) } });
const guild = (id, role, rows) => ({
  id, memberCount: rows.length,
  roles: { fetch: async () => ({ id: role }) },
  members: { fetch: async () => new Map(rows.map(row => [row.id, row])) },
});

async function harness({ rows = [], roles = { A: "roleA", B: "roleB" }, failUpsert = false } = {}) {
  const state = { rows: new Map(rows.map(row => [`${row.guild_id}:${row.user_id}`, row])), errors: [], writes: [] };
  const supabase = {
    from(table) {
      assert.equal(table, "booster_status");
      return {
        select() {
          return { eq(_field, id) {
            return { order() {
              return { async range(start, end) {
                const found = [...state.rows.values()].filter(row => row.guild_id === id).sort((a,b) => a.user_id.localeCompare(b.user_id));
                return { data: found.slice(start,end+1),error:null };
              }};
            }};
          }};
        },
        async upsert(values) {
          const entries = Array.isArray(values) ? values : [values];
          if (failUpsert && entries.some(row => row.guild_id === "A")) return { error: Error("fixture DB failure") };
          for (const row of entries) {
            state.writes.push(["upsert", row.guild_id, row.user_id]);
            state.rows.set(`${row.guild_id}:${row.user_id}`, row);
          }
          return { error:null };
        },
        delete() {
          const remove=(guildId,userIds)=>{
            for(const id of userIds){state.writes.push(["delete",guildId,id]);state.rows.delete(`${guildId}:${id}`);}
            return {error:null};
          };
          return { eq(_field,guildId) {return { async in(_field,userIds) {return remove(guildId,userIds);} };},
            async match(row){return remove(row.guild_id,[row.user_id]);} };
        },
      };
    },
  };
  const exportsBySpecifier = {
    "../config.mjs": { default:{chatBonus:{booster_coin:{roles}}} },
    "../utils/supabaseClient.mjs": { getSupabaseClient:()=>supabase },
  };
  const ctx=createContext({console:{log(){},error:(...args)=>state.errors.push(args)}});
  const mod=new SourceTextModule(await readFile(new URL("../tasks/booster-sync.mjs",import.meta.url),"utf8"),{context:ctx});
  await mod.link(specifier=>{
    const values=exportsBySpecifier[specifier];assert.ok(values);
    return new SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v);},{context:ctx});
  });
  await mod.evaluate();return {state,...mod.namespace};
}

test("a failing guild snapshot leaves its saved boosters, while other guilds reconcile",async()=>{
  const h=await harness({rows:[{guild_id:"A",user_id:"keep"},{guild_id:"B",user_id:"old"}]});
  const client={guilds:{fetch:async id=>{if(id==="A")throw Error("fixture outage");return guild("B","roleB",[member("new","roleB"),member("not-booster")]);}}};
  await h.synchronizeBoosters(client);
  assert.deepEqual([...h.state.rows.keys()].sort(),["A:keep","B:new"]);
  assert.equal(h.state.errors.length,1);
  assert.ok(h.state.writes.every(entry=>entry[1]==="B"));
  assert.equal(h.state.writes[0][0],"upsert");
});

test("failed upsert and incomplete member snapshots never delete existing records",async()=>{
  for(const incomplete of [false,true]){
    const h=await harness({rows:[{guild_id:"A",user_id:"keep"}],roles:{A:"roleA"},failUpsert:!incomplete});
    const fixture=guild("A","roleA",[member("new","roleA")]);
    if(incomplete)fixture.memberCount++;
    await h.synchronizeBoosters({guilds:{fetch:async()=>fixture}});
    assert.deepEqual([...h.state.rows.keys()],["A:keep"]);
    assert.equal(h.state.errors.length,1);
    assert.ok(!h.state.writes.some(row=>row[0]==="delete"));
  }
});

test("role changes during a startup snapshot complete after it in event order",async()=>{
  const h=await harness({roles:{A:"roleA"}});
  const started=deferred(),release=deferred();
  const fixture=guild("A","roleA",[member("one","roleA")]);
  fixture.members.fetch=async()=>{started.resolve();await release.promise;return new Map([["one",member("one","roleA")]]);};
  const sync=h.synchronizeBoosters({guilds:{fetch:async()=>fixture}});
  await started.promise;
  const stopped=h.recordBoosterRoleChange("one","A",false);
  const added=h.recordBoosterRoleChange("two","A",true);
  release.resolve();
  await Promise.all([sync,stopped,added]);
  assert.deepEqual([...h.state.rows.keys()],["A:two"]);
  assert.deepEqual(h.state.writes,[["upsert","A","one"],["delete","A","one"],["upsert","A","two"]]);
});
