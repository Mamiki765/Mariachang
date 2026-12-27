// 同じ定期処理の起動直後・cron・手動呼び出しを、同一プロセスで重ねない。
// 通常の同時呼び出しは実行中の結果を待つ。強制処理を通常処理で代用せず、
// 実行中なら1回だけ予約して完了後に走らせる。
export function singleFlightTask(task) {
  let latest;
  return (client, force = false) => {
    if (latest && (!force || latest.force)) {
      return latest.promise;
    }

    const run = () => task(client, force);
    const previous = latest;
    const entry = { force };
    const result = previous
      ? previous.promise.then(run, run)
      : Promise.resolve().then(run);

    entry.promise = result.finally(() => {
      if (latest === entry) latest = undefined;
    });
    latest = entry;
    return entry.promise;
  };
}
