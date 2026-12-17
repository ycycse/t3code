// oxlint-disable effecttsgo/node-builtin-import -- The standalone Electron installer uses native Ed25519, file streams and synchronous bundle swaps.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeStreamPromises from "node:stream/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import type * as Electron from "electron";

const run = NodeUtil.promisify(NodeChildProcess.execFile);
const product = "T3 WAgent.app";
const channel = "T3-WAgent-mac-arm64";
const releases = "https://github.com/ycycse/t3code/releases";
type Fetch = typeof Electron.net.fetch;
type Build = { build: number; key: string };
type Release = ReturnType<typeof verifyRelease>;

export function verifyRelease(data: string, key: string) {
  const { build, digest, signature } = JSON.parse(data);
  if (
    !Number.isSafeInteger(build) ||
    build < 1 ||
    typeof digest !== "string" ||
    !/^[a-f0-9]{64}$/.test(digest) ||
    typeof signature !== "string" ||
    !NodeCrypto.verify(
      null,
      Buffer.from(`${channel}:${build}:${digest}`),
      key,
      Buffer.from(signature, "base64"),
    )
  ) {
    throw new Error("更新签名无效。");
  }
  return { build: Number(build), digest };
}

export async function verifyImage(file: string, digest: string) {
  const hash = NodeCrypto.createHash("sha256");
  for await (const chunk of NodeFS.createReadStream(file)) hash.update(chunk);
  if (hash.digest("hex") !== digest) throw new Error("更新包校验失败。");
}

// Keep both renames on the same filesystem. If rollback itself fails, preserve previous.app.
export function swapBundle(current: string, staging: string) {
  const backup = NodePath.join(staging, "previous.app");
  NodeFS.renameSync(current, backup);
  try {
    NodeFS.renameSync(NodePath.join(staging, product), current);
  } catch (error) {
    NodeFS.renameSync(backup, current);
    throw error;
  }
}

// GitHub redirects release assets to expiring CDN URLs. Only the embedded public
// key authorizes a build and its digest. Never accept a download URL from the manifest.
async function* asset(fetch: Fetch, path: string, limit: number, timeout: number) {
  const response = await fetch(releases + path, {
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(timeout),
  });
  const { body } = response;
  if (!response.ok || !body) {
    await body?.cancel();
    throw new Error("GitHub Releases 下载失败 (HTTP " + response.status + ")。");
  }
  const reader = body.getReader();
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return;
      size += chunk.value.byteLength;
      if (size > limit) throw new Error("更新文件超过大小限制。");
      yield chunk.value;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function latestRelease(fetch: Fetch, key: string) {
  const chunks = [];
  for await (const chunk of asset(fetch, "/latest/download/latest.json", 16384, 20000)) {
    chunks.push(chunk);
  }
  return verifyRelease(Buffer.concat(chunks).toString("utf8"), key);
}

export async function downloadImage(fetch: Fetch, release: Release, destination: string) {
  const path = `/download/wagent-build-${release.build}/T3-WAgent-${release.build}-arm64.dmg`;
  await NodeStreamPromises.pipeline(
    asset(fetch, path, 1024 ** 3, 15 * 60_000),
    NodeFS.createWriteStream(destination, { flags: "wx", mode: 0o600 }),
  );
  await verifyImage(destination, release.digest);
}

async function stageBundle(fetch: Fetch, release: Release, next: string) {
  const temp = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-wagent-"));
  const copy = NodePath.join(temp, "release.dmg");
  const volume = NodePath.join(temp, "volume");
  let mounted = false;
  try {
    await downloadImage(fetch, release, copy);
    await run("/usr/bin/hdiutil", [
      "attach",
      "-readonly",
      "-nobrowse",
      "-mountpoint",
      volume,
      copy,
    ]);
    mounted = true;
    const source = NodePath.join(volume, product);
    const plist = NodePath.join(source, "Contents/Info.plist");
    const field = async (key: string) =>
      (await run("/usr/bin/plutil", ["-extract", key, "raw", plist])).stdout.trim();
    if (
      (await field("CFBundleIdentifier")) !== "local.will.t3wagent" ||
      (await field("CFBundleVersion")) !== String(release.build)
    )
      throw new Error("更新包与当前应用不匹配。");
    await run("/usr/bin/ditto", [source, next]);
    await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", next]);
  } finally {
    if (mounted) await run("/usr/bin/hdiutil", ["detach", volume]);
    await NodeFSP.rm(temp, { recursive: true, force: true });
  }
}

export async function installRelease(
  current: string,
  fetch: Fetch,
  release: Release,
  confirmRestart: () => Promise<boolean>,
) {
  if (NodePath.basename(current) !== product || current.startsWith("/Volumes/")) {
    throw new Error("请先把 T3 WAgent 拖到应用程序文件夹，从那里打开后再更新。");
  }
  const staging = await NodeFSP.mkdtemp(NodePath.join(NodePath.dirname(current), ".t3-wagent-"));
  const next = NodePath.join(staging, product);
  try {
    await stageBundle(fetch, release, next);
    if (!(await confirmRestart())) {
      await NodeFSP.rm(staging, { recursive: true, force: true });
      return;
    }
    swapBundle(current, staging);
    return staging;
  } catch (error) {
    await NodeFSP.rm(next, { recursive: true, force: true });
    await NodeFSP.rmdir(staging).catch(() => undefined);
    throw error;
  }
}

let checking = false;

export async function checkWagentUpdate(electron: typeof Electron) {
  if (checking) return;
  checking = true;
  const { app, dialog, shell } = electron;
  try {
    const config: Build = JSON.parse(
      await NodeFSP.readFile(NodePath.join(process.resourcesPath, "wagent-release.json"), "utf8"),
    );
    const fetch = electron.net.fetch.bind(electron.net);
    const release = await latestRelease(fetch, config.key);
    if (release.build <= config.build) {
      await dialog.showMessageBox({
        message: `T3 WAgent 已是最新版本（构建 ${config.build}）`,
        buttons: ["好"],
      });
      return;
    }
    const { response } = await dialog.showMessageBox({
      message: `下载 T3 WAgent 构建 ${release.build}？`,
      detail: "下载并校验完成后，会请你确认是否重启。",
      buttons: ["下载更新", "稍后"],
      defaultId: 1,
      cancelId: 1,
    });
    if (response !== 0) return;
    const current = NodePath.dirname(NodePath.dirname(NodePath.dirname(app.getPath("exe"))));
    const staging = await installRelease(current, fetch, release, async () => {
      const answer = await dialog.showMessageBox({
        message: `构建 ${release.build} 已通过校验，立即安装并重启？`,
        detail: "请先保存未发送的 WAgent 草稿。取消后将删除本次下载。",
        buttons: ["更新并重启", "取消"],
        defaultId: 1,
        cancelId: 1,
      });
      return answer.response === 0;
    });
    if (!staging) return;
    await shell.trashItem(staging).catch(() => undefined);
    app.relaunch();
    app.quit();
  } catch (error) {
    await dialog.showMessageBox({
      type: "error",
      message: "无法更新 T3 WAgent",
      detail: error instanceof Error ? error.message : String(error),
      buttons: ["好"],
    });
  } finally {
    checking = false;
  }
}
