// Personal Apple Silicon build. Reuse only the matching distribution's runtime dependencies
// and native helpers. The Electron shell, server and frontend come from this checkout.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";

const root = NodePath.resolve(import.meta.dirname, "..");
const outputs = NodePath.resolve(root, "..");
const work = NodePath.resolve(outputs, "../work");
const mac = NodePath.join(work, "packaging");
const releases = NodePath.join(mac, "releases");
const build = Number(process.argv[2]);
const dry = process.argv.includes("--stage-only");
// oxlint-disable-next-line t3code/no-global-process-runtime -- Standalone packaging CLI checks the build host before loading Electron.
const macArm = process.platform === "darwin" && process.arch === "arm64";
if (!macArm || !Number.isSafeInteger(build) || build < 1) {
  throw new Error("Run on macOS arm64 with a positive build number.");
}
NodeFS.mkdirSync(releases, { recursive: true });
const latest = NodePath.join(releases, "latest.json");
if (
  !dry &&
  NodeFS.existsSync(latest) &&
  JSON.parse(NodeFS.readFileSync(latest, "utf8")).build >= build
)
  throw new Error("Choose a higher build number.");
const exec = (cmd, args) => NodeChildProcess.execFileSync(cmd, args, { encoding: "utf8" }).trim();
// The upload step must never guess which commit produced a previously signed image.
const sourceCommit = () => {
  if (exec("git", ["-C", root, "status", "--porcelain"]))
    throw new Error("Commit the desktop changes before signing a release.");
  return exec("git", ["-C", root, "rev-parse", "HEAD"]);
};
const commit = dry ? undefined : sourceCommit();
const beta = "/Applications/T3 Code (Beta).app/Contents";
const version = "0.1.16";
const electron = NodePath.join(root, "apps/desktop/node_modules/electron/dist");
const field = (plist, name) => exec("/usr/bin/plutil", ["-extract", name, "raw", plist]);
if (
  field(NodePath.join(beta, "Info.plist"), "CFBundleShortVersionString") !== version ||
  field(
    NodePath.join(beta, "Frameworks/Electron Framework.framework/Resources/Info.plist"),
    "CFBundleVersion",
  ) !== NodeFS.readFileSync(NodePath.join(electron, "version"), "utf8").trim()
) {
  throw new Error("The local dependency source must match this checkout and Electron.");
}
const keyFile = NodePath.join(mac, "release-key.pem");
// Keep the trust root stable even when building on a new machine.
const publicKey = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA+IryuVe4CjKyPGfl3PqWVx0VOdUKato+yZQmYb8/GtU=
-----END PUBLIC KEY-----
`;
const key = dry ? null : NodeCrypto.createPrivateKey(NodeFS.readFileSync(keyFile));
if (key && NodeCrypto.createPublicKey(key).export({ type: "spki", format: "pem" }) !== publicKey)
  throw new Error("Signing key does not match installed T3 WAgent clients.");
const config = { build, key: publicKey };
const stage = NodeFS.mkdtempSync(NodePath.join(mac, "stage-"));
// Keep the on-disk path stable for existing updaters, including on the first upgrade.
const payload = NodePath.join(stage, "T3 WAgent.app");
const productName = "T3 Code Personal";
const contents = NodePath.join(payload, "Contents");
const resources = NodePath.join(contents, "Resources");
const app = NodePath.join(resources, "app");
const origin = NodePath.join(beta, "Resources");
const ditto = (from, to) => exec("/usr/bin/ditto", [from, to]);
ditto(NodePath.join(electron, "Electron.app"), payload);
NodeFS.rmSync(NodePath.join(resources, "default_app.asar"));
const desktop = NodeModule.createRequire(NodePath.join(root, "apps/desktop/package.json"));
const builder = NodeModule.createRequire(desktop.resolve("electron-builder"));
const asar = NodeModule.createRequire(builder.resolve("app-builder-lib"))("@electron/asar");
const archive = NodePath.join(origin, "app.asar");
const pkg = JSON.parse(asar.extractFile(archive, "package.json"));
const cached = NodePath.join(mac, "deps-" + version);
if (!NodeFS.existsSync(cached)) {
  const unpacked = NodeFS.mkdtempSync(NodePath.join(mac, "deps-tmp-"));
  asar.extractAll(archive, unpacked);
  NodeFS.renameSync(unpacked, cached);
}
ditto(NodePath.join(cached, "node_modules"), NodePath.join(app, "node_modules"));
ditto(
  NodePath.join(cached, "apps/desktop/prod-resources"),
  NodePath.join(app, "apps/desktop/prod-resources"),
);
for (const name of [
  "apple-speech",
  "resource-monitor",
  "node_modules",
  "icon.icns",
  "LICENSE.electron.txt",
  "LICENSES.chromium.html",
])
  ditto(NodePath.join(origin, name), NodePath.join(resources, name));
for (const name of ["apps/desktop/dist-electron", "apps/server/dist"]) {
  NodeFS.cpSync(NodePath.join(root, name), NodePath.join(app, name), {
    recursive: true,
    filter: (f) => !f.endsWith(".map"),
  });
}
ditto(NodePath.join(root, "LICENSE"), NodePath.join(resources, "LICENSE.t3code.txt"));
NodeFS.writeFileSync(NodePath.join(resources, "wagent-release.json"), JSON.stringify(config));
const boot = NodePath.join(app, "apps/desktop/dist-electron/boot.cjs");
NodeFS.writeFileSync(
  boot,
  `const profile = process.env.T3_WAGENT_DATA_DIR || require("node:path").join(require("node:os").homedir(), "Library", "Application Support", "T3 WAgent", "profile");
const data = require("node:fs").existsSync(profile) ? require("node:fs").realpathSync(profile) : profile;
process.env.T3CODE_HOME = require("node:path").join(data,"local");
process.env.T3CODE_DESKTOP_PROFILE_ROOT = require("node:path").join(data,"desktop");
process.env.T3CODE_DISABLE_AUTO_UPDATE = "true";
process.env.T3_WAGENT_BUILD = "${build}";
delete process.env.VITE_DEV_SERVER_URL;
delete process.env.T3CODE_PORT;
` + NodeFS.readFileSync(boot, "utf8"),
);
NodeFS.writeFileSync(
  NodePath.join(app, "package.json"),
  JSON.stringify({
    name: "t3-wagent",
    productName,
    version,
    main: pkg.main,
    private: true,
    license: pkg.license,
    dependencies: pkg.dependencies,
  }),
);
const plist = NodePath.join(contents, "Info.plist");
NodeFS.renameSync(
  NodePath.join(contents, "MacOS/Electron"),
  NodePath.join(contents, "MacOS/T3 WAgent"),
);
for (const [k, v] of Object.entries({
  CFBundleExecutable: "T3 WAgent",
  CFBundleIdentifier: "local.will.t3wagent",
  CFBundleName: productName,
  CFBundleDisplayName: productName,
  CFBundleIconFile: "icon.icns",
  CFBundleVersion: String(build),
  CFBundleShortVersionString: version,
  NSMicrophoneUsageDescription: "This app uses the microphone for dictation when you request it.",
}))
  exec("/usr/bin/plutil", ["-replace", k, "-string", v, plist]);
exec("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", "--timestamp=none", payload]);
exec("/usr/bin/codesign", ["--verify", "--deep", "--strict", payload]);
console.log("Staged:", payload);
if (key) {
  NodeFS.symlinkSync("/Applications", NodePath.join(stage, "Applications"));
  const filename = `T3-WAgent-${build}-arm64.dmg`;
  const out = NodePath.join(outputs, filename);
  const temp = NodePath.join(mac, filename);
  exec("/usr/bin/hdiutil", [
    "create",
    "-volname",
    "T3 WAgent",
    "-srcfolder",
    stage,
    "-format",
    "UDZO",
    "-fs",
    "HFS+",
    temp,
  ]);
  exec("/usr/bin/hdiutil", ["verify", temp]);
  const hash = NodeCrypto.createHash("sha256");
  for await (const chunk of NodeFS.createReadStream(temp)) hash.update(chunk);
  const digest = hash.digest("hex");
  const signature = NodeCrypto.sign(
    null,
    Buffer.from(`T3-WAgent-mac-arm64:${build}:${digest}`),
    key,
  ).toString("base64");
  if (sourceCommit() !== commit) throw new Error("Checkout changed during packaging.");
  NodeFS.writeFileSync(
    NodePath.join(mac, filename + ".source.json"),
    JSON.stringify({ commit, digest }),
  );
  NodeFS.copyFileSync(temp, NodePath.join(releases, filename));
  NodeFS.renameSync(temp, out);
  NodeFS.writeFileSync(latest + ".new", JSON.stringify({ build, digest, signature }));
  NodeFS.renameSync(latest + ".new", latest);
  NodeFS.rmSync(stage, { recursive: true, force: true });
  console.log("Released:", out, digest);
}
