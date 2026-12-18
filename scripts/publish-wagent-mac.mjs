// Release only signed desktop images for this channel. The signing key never enters this process.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { verifyImage, verifyRelease } from "../apps/desktop/src/wagent/updates.ts";

const repo = "ycycse/t3code";
const branch = "feature/ssh-wagent";
const root = NodePath.resolve(import.meta.dirname, "..");
const packaging = NodePath.resolve(root, "../../work/packaging");
const manifest = "latest.json";
const apiHost = "https://api.github.com";
const repoHost = apiHost + "/repos/" + repo;
const uploadHost = "https://uploads.github.com/repos/" + repo;
const releases = "https://github.com/" + repo + "/releases";

function check(condition, message) {
  if (!condition) throw new Error(message);
}

// Use a dedicated Internet password, separate from the user's Git login on github.com.
function keychain(token) {
  const input =
    "protocol=https\nhost=api.github.com\npath=repos/" + repo + "\nusername=wagent-releases\n";
  const result = NodeChildProcess.execFileSync(
    "git",
    ["credential-osxkeychain", token ? "store" : "get"],
    {
      encoding: "utf8",
      input: input + (token ? "password=" + token + "\n" : "") + "\n",
      stdio: ["pipe", "pipe", "ignore"],
    },
  );
  return result.match(/^password=(.+)$/m)?.[1];
}

function github(token) {
  check(!token || /^[A-Za-z0-9_]+$/.test(token), "Invalid token format.");
  return (path, { method = "GET", body, file, allowMissing = false } = {}) => {
    // Feed the header through stdin. Never follow a redirect carrying a credential.
    const args = [
      "-q",
      "-sS",
      "--http1.1",
      "--connect-timeout",
      "30",
      "--max-time",
      file ? "1800" : "90",
      "-H",
      "@-",
      "-H",
      "Accept: application/vnd.github+json",
      "-X",
      method,
      "-w",
      "\n%{http_code}",
    ];
    if (method === "GET") args.push("--retry", "2");
    if (file)
      args.push(
        "-H",
        "Expect:",
        "-H",
        "Content-Type: " +
          (file.name === manifest ? "application/json" : "application/octet-stream"),
        "--upload-file",
        file.path,
      );
    if (body)
      args.push("-H", "Content-Type: application/json", "--data-binary", JSON.stringify(body));
    const output = NodeChildProcess.execFileSync(
      "curl",
      [...args, (file ? uploadHost : path === "/user" ? apiHost : repoHost) + path],
      {
        encoding: "utf8",
        input: token ? "Authorization: Bearer " + token + "\n" : "",
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    const status = Number(output.slice(-3));
    if (allowMissing && status === 404) return null;
    check(status >= 200 && status < 300, method + " " + path + " returned HTTP " + status);
    return JSON.parse(output.slice(0, -4) || "null");
  };
}

async function signedFiles(build) {
  const directory = NodePath.resolve(packaging, "releases");
  const name = "T3-WAgent-" + build + "-arm64.dmg";
  const path = NodePath.resolve(directory, name);
  const file = NodePath.resolve(directory, manifest);
  const data = NodeFS.readFileSync(file);
  const { key } = JSON.parse(
    NodeFS.readFileSync(
      "/Applications/T3 WAgent.app/Contents/Resources/wagent-release.json",
      "utf8",
    ),
  );
  const release = verifyRelease(data.toString("utf8"), key);
  check(
    release.build === build && data.length <= 16384 && NodeFS.statSync(path).size <= 1024 ** 3,
    "Wrong build or oversized assets.",
  );
  await verifyImage(path, release.digest);
  return [
    { name, path, size: NodeFS.statSync(path).size, digest: "sha256:" + release.digest },
    {
      name: manifest,
      path: file,
      size: data.length,
      digest: "sha256:" + NodeCrypto.createHash("sha256").update(data).digest("hex"),
    },
  ];
}

function matches(asset, file) {
  return (
    asset.state === "uploaded" &&
    asset.name === file.name &&
    asset.size === file.size &&
    asset.digest === file.digest
  );
}

function verifyAssets(release, files) {
  check(
    release.assets.length === files.length &&
      files.every((file) => release.assets.some((a) => matches(a, file))),
    "GitHub assets differ from the signed local files.",
  );
}

function verifyPublic(release, tag, files) {
  check(
    !release.draft && !release.prerelease && release.tag_name === tag,
    "Unexpected latest release.",
  );
  verifyAssets(release, files);
  for (const asset of release.assets) {
    check(
      asset.browser_download_url === releases + "/download/" + tag + "/" + asset.name,
      "Unexpected download URL.",
    );
  }
}

// A retry reconciles the tag, draft and uploaded bytes before repeating any write.
export function publishRelease(api, { build, commit, notes, files }) {
  const tag = "wagent-build-" + build;
  const title = "T3 WAgent · Build " + build + " (macOS arm64)";
  const latest = api("/releases/latest");
  const current = /^wagent-build-(\d+)$/.exec(latest.tag_name);
  check(current && Number(current[1]) <= build, "Refusing to replace an unknown or newer release.");
  const refPath = "/git/ref/tags/" + tag;
  const ref = api(refPath, { allowMissing: true });
  if (ref) check(ref.object.sha === commit, "Tag points at another commit.");
  if (latest.tag_name === tag) {
    check(ref, "Missing release tag.");
    verifyPublic(latest, tag, files);
    return latest;
  }
  check(
    api("/git/ref/heads/" + branch).object.sha === commit,
    "Push the exact build commit to " + branch + " first.",
  );
  const author = api("/user").id;
  check(author, "Missing authenticated GitHub user.");
  const candidates = api("/releases?per_page=100").filter(
    (r) => r.tag_name === tag || r.name === title,
  );
  check(candidates.length <= 1, "Ambiguous release drafts.");
  const metadata = {
    tag_name: tag,
    target_commitish: commit,
    name: title,
    body: notes,
    prerelease: false,
  };
  // A failed GitHub upload may leave an empty starter. Only retry our own draft assets.
  const interrupted = (a) =>
    a.state === "starter" &&
    a.size === 0 &&
    a.uploader?.id === author &&
    Date.parse(a.updated_at) < Date.now() - 30 * 60_000;
  const checkDraft = (r) => {
    check(
      r.draft &&
        r.author?.id === author &&
        !r.prerelease &&
        r.name === title &&
        (r.tag_name === tag || r.tag_name.startsWith("untagged-")) &&
        r.target_commitish === commit &&
        r.body?.replaceAll("\r\n", "\n").trim() === notes.replaceAll("\r\n", "\n").trim(),
      "Release draft differs. Review it before continuing.",
    );
    for (const a of r.assets) {
      check(
        files.some((file) => matches(a, file) || (file.name === a.name && interrupted(a))),
        "Unexpected, incomplete or mismatched asset. Review the draft.",
      );
    }
  };
  if (candidates.length) checkDraft(candidates[0]);
  if (!ref) api("/git/refs", { method: "POST", body: { ref: "refs/tags/" + tag, sha: commit } });
  const draft =
    candidates[0] ?? api("/releases", { method: "POST", body: { ...metadata, draft: true } });
  if (!candidates.length) checkDraft(draft);
  const path = "/releases/" + draft.id;
  for (const file of files) {
    const existing = draft.assets.find((a) => a.name === file.name);
    if (existing) {
      if (matches(existing, file)) continue;
      const currentDraft = api(path);
      checkDraft(currentDraft);
      const current = currentDraft.assets.find((a) => a.id === existing.id);
      check(
        current?.name === file.name && interrupted(current),
        "Draft asset changed during retry.",
      );
      api("/releases/assets/" + existing.id, { method: "DELETE" });
    }
    console.log("Uploading", file.name);
    const asset = api(path + "/assets?name=" + file.name, { method: "POST", file });
    check(matches(asset, file), "Upload failed verification for " + file.name);
  }
  const ready = api(path);
  checkDraft(ready);
  verifyAssets(ready, files);
  check(
    api(refPath).object.sha === commit && api("/releases/latest").id === latest.id,
    "Tag or latest release changed during upload.",
  );
  const published = api(path, {
    method: "PATCH",
    body: { ...metadata, draft: false, make_latest: "true" },
  });
  verifyPublic(published, tag, files);
  return published;
}

async function main([arg, notesPath]) {
  if (arg === "--login") {
    check(!process.stdin.isTTY, "Supply the token on stdin from a private prompt.");
    const token = NodeFS.readFileSync(0, "utf8").trim();
    check(token.startsWith("github_pat_"), "Use a fine-grained personal access token.");
    const repository = github(token)("");
    check(
      repository.full_name === repo && repository.permissions?.push,
      "The token cannot access the release repository.",
    );
    keychain(token);
    check(keychain() === token, "Failed to save the release credential.");
    console.log("Stored the release credential in macOS Keychain.");
    return;
  }
  const verify = arg === "--verify";
  const build = Number(verify ? notesPath : arg);
  check(
    Number.isSafeInteger(build) && build > 0 && notesPath,
    "Usage: node scripts/publish-wagent-mac.mjs <build> <notes.md> | --verify <build> | --login",
  );
  const files = await signedFiles(build);
  const tag = "wagent-build-" + build;
  if (!verify) {
    const git = (...args) =>
      NodeChildProcess.execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
    const { commit, digest } = JSON.parse(
      NodeFS.readFileSync(NodePath.resolve(packaging, files[0].name + ".source.json"), "utf8"),
    );
    check("sha256:" + digest === files[0].digest, "Image differs from the build receipt.");
    check(
      commit === git("rev-parse", "HEAD") && !git("status", "--porcelain"),
      "Use the clean checkout that signed this build.",
    );
    const notes = NodeFS.readFileSync(notesPath, "utf8").trim();
    check(notes && notes.length < 120000, "Provide release notes.");
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || keychain();
    check(token, "Set GH_TOKEN or use --login first.");
    publishRelease(github(token), { build, commit, notes, files });
  }
  verifyPublic(github()("/releases/latest"), tag, files);
  const data = NodeChildProcess.execFileSync(
    "curl",
    [
      "-q",
      "-fsSL",
      "--proto",
      "=https",
      "--retry",
      "2",
      "--max-time",
      "90",
      releases + "/latest/download/" + manifest,
    ],
    { maxBuffer: 16384 },
  );
  check(
    data.equals(NodeFS.readFileSync(files[1].path)),
    "The public update manifest does not match.",
  );
  console.log("Verified", releases + "/tag/" + tag);
}

if (import.meta.main) {
  await main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
