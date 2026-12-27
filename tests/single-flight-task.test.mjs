import test from "node:test";
import assert from "node:assert/strict";
import { singleFlightTask } from "../utils/singleFlightTask.mjs";

function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

test("通常の同時呼び出しを共有し、手動強制処理は完了後に一度だけ通す", async () => {
  const normal = deferred();
  const forced = deferred();
  const started = deferred();
  const calls = [];
  const run = singleFlightTask((client, force) => {
    calls.push({ client, force });
    if (force) {
      started.resolve();
      return forced.promise;
    }
    return normal.promise;
  });

  const first = run("scheduled");
  assert.equal(run("another schedule"), first);
  const second = run("operator", true);
  assert.notEqual(first, second);
  assert.equal(run("another operator", true), second);
  assert.equal(run("startup"), second);
  await Promise.resolve();
  assert.deepEqual(calls, [{ client: "scheduled", force: false }]);

  normal.resolve("normal result");
  assert.equal(await first, "normal result");
  await started.promise;
  assert.deepEqual(calls, [
    { client: "scheduled", force: false }, { client: "operator", force: true },
  ]);
  forced.resolve("forced result");
  assert.equal(await second, "forced result");

  const later = run("next scheduled");
  assert.notEqual(later, first);
  assert.equal(await later, "normal result");
  assert.equal(calls.at(-1).client, "next scheduled");
});

test("異常終了しても後続の強制・通常処理をロックしない", async () => {
  const requests = [];
  const run = singleFlightTask(async (client, force) => {
    requests.push([client, force]);
    if (client === "failed") throw Error("fixture");
    return client;
  });
  const failure = run("failed");
  const recovery = run("recovery", true);
  await assert.rejects(failure, /fixture/);
  assert.equal(await recovery, "recovery");
  assert.equal(await run("next"), "next");
  assert.deepEqual(requests, [["failed", false], ["recovery", true], ["next", false]]);
});
