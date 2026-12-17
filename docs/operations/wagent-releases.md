# Publishing a T3 WAgent update

Build on an Apple Silicon Mac with the matching T3 Code (Beta) 0.1.16 app in Applications and the desktop workspace dependencies installed. Use a clean checkout of [feature/ssh-wagent](https://github.com/ycycse/t3code/tree/feature/ssh-wagent) pushed to the fork. Choose a build number higher than all previous releases.

The packaging script expects the existing Ed25519 signing key at `../../work/packaging/release-key.pem` relative to the repository root. Keep it on the signing machine. To test the app without a key, append `--stage-only` to the packaging command.

```sh
build=12
vp run build:desktop && node scripts/build-wagent-mac.mjs "$build"
```

Check the app in the image with a fresh profile. Verify the build number, digest and signature in the local release folder and check that the image contains no private configuration. Create the tag at the exact build commit. Publish only the disk image and its matching signed manifest together. For example, from the same checkout with GitHub CLI authenticated to the fork, run

```sh
git tag "wagent-build-$build" HEAD
git push fork "refs/tags/wagent-build-$build"
dir=../../work/packaging/releases
gh release create "wagent-build-$build" --repo ycycse/t3code --verify-tag --latest \
  --title "T3 WAgent · Build $build (macOS arm64)" --notes-file /path/to/release-notes.md \
  "$dir/T3-WAgent-$build-arm64.dmg" "$dir/latest.json"
```

Alternatively, select the pushed tag in the [release editor](https://github.com/ycycse/t3code/releases/new), attach the same two files and mark the release as latest. Compare the public [manifest](https://github.com/ycycse/t3code/releases/latest/download/latest.json) with the local file and test **Check for Updates** in a disposable installation. If a correction is necessary, publish a higher build number.
