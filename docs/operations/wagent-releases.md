# Publishing a T3 WAgent update

[中文开发与发布指南](wagent-guide.zh-CN.md) · [Desktop setup](../user/remote-access.md#personal-apple-silicon-build) · [Packaging script](../../scripts/build-wagent-mac.mjs) · [Update client](../../apps/desktop/src/wagent/updates.ts)

This runbook covers the Apple Silicon channel on [ycycse/t3code](https://github.com/ycycse/t3code/tree/feature/ssh-wagent). The desktop update leaves the Companion server untouched. Run the commands from the repository root in one shell. Stop at any failed check.

## 1. Try a build without the signing key

Use `feature/ssh-wagent`. Install dependencies with `vp i` and run `vp run dev:desktop` for interactive development. Packaging requires an Apple Silicon Mac and `/Applications/T3 Code (Beta).app` version `0.1.16` with the matching Electron framework. The script takes the native helpers and runtime dependencies from that installation.

```sh
vp run --filter @t3tools/desktop ensure:electron
vp run build:desktop
node scripts/build-wagent-mac.mjs 1 --stage-only
```

Launch the app printed after `Staged:` with a [fresh test profile](wagent-guide.zh-CN.md#本地试装). Check a local thread, a test Companion account, terminal quoting and the file reader. No release assets or update manifest are written in this mode.

## 2. Prepare a release on the signing Mac

在签名机核对仓库、提交和构建号。构建号必须高于所有已分发的版本，包括仅在本地分发的版本。

- Review [the upstream branding policy](../../TRADEMARK.md) and the contents of the image before distribution. Check for private URLs, credentials, local paths and profile data.
- Keep the existing Ed25519 private key at `../../work/packaging/release-key.pem`, outside the checkout. The script checks it against the embedded public key. For a new channel, see [独立发行](wagent-guide.zh-CN.md#独立发行).
- Check both tag history and the local manifest. A full build replaces the local `latest.json` immediately. Keep copies of older manifests with their matching images. The updater compares integer build numbers, independently of the upstream app version.

```sh
repo=ycycse/t3code
remote=origin
branch=feature/ssh-wagent
dir=../../work/packaging/releases
git remote get-url --push "$remote"
git ls-remote --tags "$remote" 'refs/tags/wagent-build-*'
if test -f "$dir/latest.json"; then cat "$dir/latest.json"; fi
```

A fresh clone uses `origin`. If `origin` points upstream, set `remote` to your fork's remote before continuing. Confirm it points to `$repo`. Run `vp run check:changed "$remote/$branch"` before pushing the reviewed code. Build from that exact pushed commit.

```sh
printf 'New build number: '
read -r build
tag="wagent-build-$build"
image="T3-WAgent-$build-arm64.dmg"
commit=$(git rev-parse HEAD)
(
  set -eu
  test -z "$(git status --porcelain)"
  git fetch --no-tags "$remote" "refs/heads/$branch"
  test "$(git rev-parse FETCH_HEAD)" = "$commit"
  vp run build:desktop
  node scripts/build-wagent-mac.mjs "$build"
)
```

## 3. Verify both files before uploading

用已信任的旧版客户端公钥验签，再核对构建号、磁盘镜像和 SHA-256。请勿从待验证的镜像中提取信任公钥。

Use the existing client's configuration below, or set `trusted` to an independently verified Ed25519 public key in PEM format for a new channel. The [updater](../../apps/desktop/src/wagent/updates.ts) verifies the signature over `T3-WAgent-mac-arm64:<build>:<digest>` and hashes the disk image. The app bundle has an ad hoc macOS signature and is not notarized.

```sh
trusted="/Applications/T3 WAgent.app/Contents/Resources/wagent-release.json"
# For a new channel, replace the line above with the path to its trusted public PEM.
hdiutil verify "$dir/$image"
node --input-type=module - "$build" "$dir" "$trusted" <<'NODE'
import { readFileSync } from "node:fs";
import { verifyImage, verifyRelease } from "./apps/desktop/src/wagent/updates.ts";

const [expected, dir, trusted] = process.argv.slice(2);
const source = readFileSync(trusted, "utf8");
const key = trusted.endsWith(".json") ? JSON.parse(source).key : source;
const release = verifyRelease(readFileSync(dir + "/latest.json", "utf8"), key);
if (String(release.build) !== expected) throw new Error("Unexpected build number");
await verifyImage(dir + "/T3-WAgent-" + expected + "-arm64.dmg", release.digest);
console.log("Verified", release.build, release.digest);
NODE
```

Mount the DMG read-only, copy the app into a disposable writable folder and test it again with a temporary profile. Keep the filename `T3 WAgent.app`. The updater checks the bundle identifier, build number and code signature before replacing the app. It accepts images up to 1 GiB and manifests up to 16 KiB.

## 4. Publish and check the public download

仅发布对应的 DMG 与 `latest.json`。标签必须指向实际打包的提交。请勿上传整个打包目录。

Create release notes outside the checkout. Include changes, known limitations and any migration steps. With GitHub CLI authenticated to the fork, run the following after reviewing the notes and the target remote.

```sh
notes="../$tag.md"
(
  set -eu
  test -s "$notes"
  git tag "$tag" "$commit"
  git push "$remote" "refs/tags/$tag"
  gh release create "$tag" --repo "$repo" --verify-tag --latest \
    --title "T3 WAgent · Build $build (macOS arm64)" --notes-file "$notes" \
    "$dir/$image" "$dir/latest.json"
)
```

Without the CLI, push the same tag and select it in the [release editor](https://github.com/ycycse/t3code/releases/new). Attach the two files, publish a stable release and mark it **Latest**. Publishing another release as Latest without `latest.json` breaks update discovery.

```sh
(
  set -eu
  check_dir="$(mktemp -d)"
  base="https://github.com/$repo/releases"
  curl -fLsS "$base/latest/download/latest.json" -o "$check_dir/latest.json"
  cmp "$check_dir/latest.json" "$dir/latest.json"
  curl -fLsS "$base/download/$tag/$image" -o "$check_dir/$image"
  cmp "$check_dir/$image" "$dir/$image"
  printf 'Public assets match the verified files in %s\n' "$dir"
)
```

On a disposable copy of an older Build 11+ client, use **Check for Updates**, confirm the new build number, install and check the relaunched app. The first prompt downloads the update. The second asks to restart. If a shipped build needs a correction, publish a higher build number with a new tag and signed manifest. Reusing a build number will not upgrade existing installations.
