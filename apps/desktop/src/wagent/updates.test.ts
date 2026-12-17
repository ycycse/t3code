// oxlint-disable effecttsgo/node-builtin-import -- The standalone Electron installer uses native Ed25519, file streams and synchronous bundle swaps.
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import * as NodeURL from "node:url";
import * as NodeFSP from "node:fs/promises";
import { it, expect } from "vite-plus/test";
import {
  verifyRelease,
  verifyImage,
  installRelease,
  swapBundle,
  downloadImage,
  latestRelease,
} from "./updates.ts";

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
  const requests: string[] = [];
  const fetch: Parameters<typeof latestRelease>[0] = async (input, init) => {
    expect(init?.credentials).toBe("omit");
    requests.push(String(input));
    return requests.length === 1
      ? Response.json({ ...release, url: "https://example.test/untrusted.dmg" })
      : new Response(await NodeFSP.readFile(file));
  };
  const verified = await latestRelease(fetch, pub);
  expect(verified).toEqual({ build: 7, digest });
  const folder = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "wagent-update-"));
  try {
    await downloadImage(fetch, verified, NodePath.join(folder, "release.dmg"));
    expect(requests).toEqual([
      "https://github.com/ycycse/t3code/releases/latest/download/latest.json",
      "https://github.com/ycycse/t3code/releases/download/wagent-build-7/T3-WAgent-7-arm64.dmg",
    ]);
    await expect(
      downloadImage(
        async () => new Response("tampered"),
        verified,
        NodePath.join(folder, "bad.dmg"),
      ),
    ).rejects.toThrow("校验失败");
  } finally {
    await NodeFSP.rm(folder, { recursive: true, force: true });
  }
  await expect(latestRelease(async () => new Response(null, { status: 404 }), pub)).rejects.toThrow(
    "HTTP 404",
  );
  await expect(latestRelease(async () => new Response("x".repeat(16385)), pub)).rejects.toThrow(
    "大小限制",
  );
  await expect(
    latestRelease(async () => Response.json({ ...release, build: 8 }), pub),
  ).rejects.toThrow("签名无效");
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
    await expect(
      installRelease(
        bundle,
        async () => {
          throw new Error("Unexpected download");
        },
        { build: 2, digest: "" },
        async () => true,
      ),
    ).rejects.toThrow("应用程序文件夹");
  }
});

it("cleans up a failed download without replacing the app or requesting a restart", async () => {
  const folder = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "wagent-update-"));
  try {
    const current = NodePath.join(folder, "T3 WAgent.app");
    await NodeFSP.mkdir(current);
    const marker = NodePath.join(current, "version");
    await NodeFSP.writeFile(marker, "original");
    await expect(
      installRelease(
        current,
        async () => new Response("truncated"),
        { build: 2, digest: "a".repeat(64) },
        async () => {
          throw new Error("Unexpected restart prompt");
        },
      ),
    ).rejects.toThrow("校验失败");
    expect(await NodeFSP.readFile(marker, "utf8")).toBe("original");
    expect(await NodeFSP.readdir(folder)).toEqual(["T3 WAgent.app"]);
  } finally {
    await NodeFSP.rm(folder, { recursive: true, force: true });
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
