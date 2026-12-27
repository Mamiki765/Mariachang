import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createContext, SourceTextModule, SyntheticModule } from "node:vm";
import { renderStickerCard } from "../utils/stickerHtml.mjs";

const deferred = () => {
  let resolve;
  const promise = new Promise(ok => { resolve = ok; });
  return { promise, resolve };
};

async function harness({ failFirst = false, failCleanup = false } = {}) {
  const firstClone = deferred();
  const releaseFirst = deferred();
  const state = { names: ["before"], reads: [], clones: [], pushes: [], cleanup: [], logs: [], errors: [] };
  const contents = new Map();
  let activeClones = 0;
  let peakClones = 0;
  const deps = {
    "simple-git": { simpleGit: local => local === undefined ? {
      async clone(_repo, dir) {
        const index = state.clones.push(dir);
        activeClones++;
        peakClones = Math.max(peakClones, activeClones);
        if (index === 1) {
          firstClone.resolve();
          await releaseFirst.promise;
        }
        activeClones--;
        if (index === 1 && failFirst) throw Error("fixture clone failure");
      }
    } : {
      async addConfig() {},
      async add() {},
      async status() { return { files: ["index.html"] }; },
      async commit() {},
      async push() { state.pushes.push(contents.get(path.join(local, "index.html"))); }
    } },
    "fs/promises": { default: {
      async mkdtemp(prefix) { return prefix + (state.clones.length + 1); },
      async rm(dir) {
        state.cleanup.push(dir);
        contents.delete(path.join(dir, "index.html"));
        if (failCleanup && state.cleanup.length === 1) throw Error("fixture cleanup failure");
      },
      async writeFile(file, html) { contents.set(file, html); }
    } },
    path: { default: path },
    "node:os": { default: os },
    "../models/database.mjs": { Sticker: { async findAll(options) {
      assert.equal(options.where.isPublic, true);
      state.reads.push([...state.names]);
      return state.names.map(name => ({ name, imageUrl: "https://example.test/icon.png" }));
    } } },
    "./stickerHtml.mjs": { renderStickerCard }
  };
  const context = createContext({
    process: { env: { GH_PAGES_TOKEN: "fixture-only" }, cwd: () => "/fixture" },
    console: { log: (...args) => state.logs.push(args), error: (...args) => state.errors.push(args) }
  });
  const mod = new SourceTextModule(await readFile(new URL("../utils/gitHubDeployer.mjs", import.meta.url), "utf8"), { context });
  await mod.link(specifier => {
    const values = deps[specifier];
    assert.ok(values, `Unexpected module: ${specifier}`);
    return new SyntheticModule(Object.keys(values), function () {
      for (const [name, value] of Object.entries(values)) this.setExport(name, value);
    }, { context });
  });
  await mod.evaluate();
  return { state, firstClone, releaseFirst, getPeak: () => peakClones, deploy: mod.namespace.deployStickerListPage };
}

test("while a page is building, later sticker edits schedule one fresh build without concurrent checkout", async () => {
  const h = await harness();
  const first = h.deploy();
  await h.firstClone.promise;
  h.state.names = ["after"];
  const second = h.deploy();
  const third = h.deploy();
  await new Promise(resolve => setImmediate(resolve));
  h.releaseFirst.resolve();
  await Promise.all([first, second, third]);

  assert.equal(h.getPeak(), 1);
  assert.deepEqual(h.state.reads, [["before"], ["after"]]);
  assert.equal(new Set(h.state.clones).size, 2);
  assert.equal(h.state.pushes.length, 2);
  assert.match(h.state.pushes.at(-1), /after/);
  assert.doesNotMatch(h.state.pushes.at(-1), /before/);
  assert.deepEqual(h.state.errors, []);
});

test("failed build and cleanup do not lose an already-requested subsequent update", async () => {
  const h = await harness({ failFirst: true, failCleanup: true });
  const first = h.deploy();
  await h.firstClone.promise;
  h.state.names = ["latest"];
  const queued = h.deploy();
  h.releaseFirst.resolve();
  await Promise.all([first, queued]);
  assert.deepEqual(h.state.reads, [["before"], ["latest"]]);
  assert.equal(h.state.errors.length, 2);
  assert.equal(h.state.pushes.length, 1);
  assert.match(h.state.pushes[0], /latest/);

  h.state.names = ["later"];
  await h.deploy();
  assert.match(h.state.pushes.at(-1), /later/);
});
