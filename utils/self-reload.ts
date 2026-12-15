/**
 * PC の「パッケージ化されていない拡張機能」向けの自己再読み込み
 *
 * Windows のタスク（scripts/windows/update-lunagen.ps1）が最新リリースの zip を
 * 読み込み元のフォルダに上書き展開する。拡張は定期的に自分のフォルダの manifest.json を
 * 読み直し、動いている版より新しければ chrome.runtime.reload() で読み込み直す。
 * unpacked の拡張は、拡張内のファイルをディスクから読むので、上書き後の版が見える。
 *
 * CRX で入れた拡張（Android の Edge Canary）には効かせない。そちらは manifest の update_url で
 * ブラウザ自身に更新させる。
 */

/** "1.22.1" 形式の版を比べる。a が新しければ true。数字以外の部分は 0 とみなす */
export function isNewerVersion(a: string, b: string): boolean {
  const pa = a.split(".").map((x) => parseInt(x, 10) || 0)
  const pb = b.split(".").map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d > 0
  }
  return false
}

/**
 * 読み込み直すべきかを決める（chrome API に触れないので単体テストできる）。
 * 生成中に読み込み直すと、その生成の応答が失われるので見送る。
 */
export function shouldReload(opts: {
  installType: string
  runningVersion: string
  diskVersion: string | null
  busy: boolean
}): boolean {
  if (opts.installType !== "development") return false
  if (opts.busy || !opts.diskVersion) return false
  return isNewerVersion(opts.diskVersion, opts.runningVersion)
}
