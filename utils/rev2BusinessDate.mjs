// ロスアカ日付はホストのTZではなく日本時間の朝8時で切り替える。
// API側の更新待ちを含めるチェックに限り、graceMinutes を指定する。
export function rev2BusinessDate(now = new Date(), graceMinutes = 0) {
  return new Date(now.getTime() + 3600_000 - graceMinutes * 60_000)
    .toISOString()
    .slice(0, 10);
}
