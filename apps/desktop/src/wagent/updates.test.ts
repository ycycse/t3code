// oxlint-disable effecttsgo/node-builtin-import -- The standalone Electron installer uses native Ed25519, file streams and synchronous bundle swaps.
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import * as NodeURL from "node:url";
import * as NodeFSP from "node:fs/promises";
import { it, expect } from "vite-plus/test";
import { verifyRelease, verifyImage, installRelease, swapBundle } from "./updates.ts";

it("binds the version and image digest to the embedded publisher key", async () => {
  const keys = NodeCrypto.generateKeyPairSync("ed25519");
  const pub = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
  const file = NodeURL.fileURLToPath(import.meta.url);
  const digest = NodeCrypto.createHash("sha256")
    .update(await NodeFSP.readFile(file))
    .digest("hex");
  const signature = NodeCrypto.sign(
    null,
    Buffer.from(`T3-WAgent-mac-arm64:7:${digest}`),
    keys.privateKey,
  ).toString("base64");
  const release = { build: 7, digest, signature };
  expect(verifyRelease(JSON.stringify(release), pub)).toEqual({ build: 7, digest });
  expect(() => verifyRelease(JSON.stringify({ ...release, build: 8 }), pub)).toThrow();
  expect(() =>
    verifyRelease(JSON.stringify({ ...release, digest: "a".repeat(64) }), pub),
  ).toThrow();
  const foreign = NodeCrypto.generateKeyPairSync("ed25519")
    .publicKey.export({ type: "spki", format: "pem" })
    .toString();
  expect(() => verifyRelease(JSON.stringify(release), foreign)).toThrow();
  await expect(verifyImage(file, digest)).resolves.toBeUndefined();
  await expect(verifyImage(file, "a".repeat(64))).rejects.toThrow();
});

it("refuses to replace the upstream app or a mounted app before touching the image", async () => {
  for (const bundle of ["/Applications/T3 Code (Beta).app", "/Volumes/T3 WAgent/T3 WAgent.app"]) {
    await expect(installRelease(bundle, "missing.dmg", "", 2)).rejects.toThrow("应用程序文件夹");
  }
});

it("restores the old application if the staged bundle disappears before replacement", async () => {
  const folder = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "wagent-swap-"));
  try {
    const current = NodePath.join(folder, "T3 WAgent.app");
    const stage = NodePath.join(folder, "staging");
    await NodeFSP.mkdir(stage);
    await NodeFSP.mkdir(current);
    const marker = NodePath.join(current, "version");
    await NodeFSP.writeFile(marker, "original");
    expect(() => swapBundle(current, stage)).toThrow(
      expect.objectContaining({ code: "ENOENT", path: NodePath.join(stage, "T3 WAgent.app") }),
    );
    expect(await NodeFSP.readFile(marker, "utf8")).toBe("original");
    expect(await NodeFSP.readdir(stage)).toEqual([]);
  } finally {
    await NodeFSP.rm(folder, { recursive: true, force: true });
  }
});
