// oxlint-disable effecttsgo/node-builtin-import -- The standalone Electron installer uses native Ed25519, file streams and synchronous bundle swaps.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import type * as Electron from "electron";

const run = NodeUtil.promisify(NodeChildProcess.execFile);
const product = "T3 WAgent.app";
const channel = "T3-WAgent-mac-arm64";
type Build = { build: number; key: string; releases: string };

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

async function stageBundle(image: string, digest: string, build: number, next: string) {
  const temp = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-wagent-"));
  const copy = NodePath.join(temp, "release.dmg");
  const volume = NodePath.join(temp, "volume");
  let mounted = false;
  try {
    await NodeFSP.copyFile(image, copy);
    await verifyImage(copy, digest);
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
      (await field("CFBundleVersion")) !== String(build)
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
  image: string,
  digest: string,
  build: number,
) {
  if (NodePath.basename(current) !== product || current.startsWith("/Volumes/")) {
    throw new Error("请先把 T3 WAgent 拖到应用程序文件夹，从那里打开后再更新。");
  }
  const staging = await NodeFSP.mkdtemp(NodePath.join(NodePath.dirname(current), ".t3-wagent-"));
  const next = NodePath.join(staging, product);
  try {
    await stageBundle(image, digest, build, next);
    swapBundle(current, staging);
    return staging;
  } catch (error) {
    await NodeFSP.rm(next, { recursive: true, force: true });
    await NodeFSP.rmdir(staging).catch(() => undefined);
    throw error;
  }
}

let checking = false;

export async function checkLocalUpdate(electron: typeof Electron) {
  if (checking) return;
  checking = true;
  const { app, dialog, shell } = electron;
  try {
    const config: Build = JSON.parse(
      await NodeFSP.readFile(NodePath.join(process.resourcesPath, "wagent-release.json"), "utf8"),
    );
    const releases = NodePath.join(NodeOS.homedir(), config.releases);
    const data = await NodeFSP.readFile(NodePath.join(releases, "latest.json"), "utf8");
    const release = verifyRelease(data, config.key);
    if (release.build <= config.build) {
      await dialog.showMessageBox({
        message: `T3 WAgent 已是最新版本（构建 ${config.build}）`,
        buttons: ["好"],
      });
      return;
    }
    const { response } = await dialog.showMessageBox({
      message: `更新 T3 WAgent 至构建 ${release.build}？`,
      detail: "更新会重启应用，请先保存未发送的 WAgent 草稿。",
      buttons: ["更新并重启", "稍后"],
      defaultId: 1,
      cancelId: 1,
    });
    if (response !== 0) return;
    const current = NodePath.dirname(NodePath.dirname(NodePath.dirname(app.getPath("exe"))));
    const staging = await installRelease(
      current,
      NodePath.join(releases, `T3-WAgent-${release.build}-arm64.dmg`),
      release.digest,
      release.build,
    );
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
