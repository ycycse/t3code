import { expect, it, vi } from "vite-plus/test";
import { publishRelease } from "./publish-wagent-mac.mjs";

const build = 17;
const commit = "1".repeat(40);
const tag = "wagent-build-17";
const files = [
  { name: "T3-WAgent-17-arm64.dmg", size: 1234, digest: "sha256:image" },
  { name: "latest.json", size: 234, digest: "sha256:manifest" },
];
const info = { build, commit, notes: "Release notes", files };

function repository() {
  const state = {
    head: commit,
    tag: null,
    latest: { id: 16, tag_name: "wagent-build-16" },
    draft: null,
    writes: [],
  };
  function respond(path, { method = "GET", body, file, allowMissing } = {}) {
    if (method !== "GET") state.writes.push(method + " " + path);
    if (path === "/user") return { id: 5 };
    if (path === "/releases/latest") return state.latest;
    if (path === "/git/ref/heads/feature/ssh-wagent") return { object: { sha: state.head } };
    if (path === "/git/ref/tags/" + tag) {
      if (!state.tag && !allowMissing) throw new Error("Missing ref");
      return state.tag;
    }
    if (path === "/releases?per_page=100") return state.draft ? [state.draft] : [];
    if (path === "/git/refs" && method === "POST") {
      expect(body).toEqual({ ref: "refs/tags/" + tag, sha: commit });
      state.tag = { object: { sha: body.sha } };
      return state.tag;
    }
    if (path === "/releases" && method === "POST") {
      expect(body).toMatchObject({ draft: true, tag_name: tag, target_commitish: commit });
      state.draft = { ...body, id: 42, assets: [], author: { id: 5 } };
      return state.draft;
    }
    if (path === "/releases/42" && method === "GET") return state.draft;
    if (method === "DELETE" && path === "/releases/assets/91") {
      state.draft.assets = state.draft.assets.filter((a) => a.id !== 91);
      return null;
    }
    if (file && method === "POST" && path === "/releases/42/assets?name=" + file.name) {
      const asset = {
        ...file,
        state: "uploaded",
        browser_download_url:
          "https://github.com/ycycse/t3code/releases/download/" + tag + "/" + file.name,
      };
      state.draft.assets.push(asset);
      return asset;
    }
    if (path === "/releases/42" && method === "PATCH") {
      expect(body).toMatchObject({ draft: false, prerelease: false, make_latest: "true" });
      expect(state.draft.assets).toMatchObject(files);
      state.latest = { ...state.draft, ...body };
      state.draft = null;
      return state.latest;
    }
    throw new Error("Unexpected request " + method + " " + path);
  }
  return { state, api: (...args) => structuredClone(respond(...args)) };
}

const writes = [
  "POST /git/refs",
  "POST /releases",
  "POST /releases/42/assets?name=T3-WAgent-17-arm64.dmg",
  "POST /releases/42/assets?name=latest.json",
  "PATCH /releases/42",
];

it.each(writes)("resumes after losing the response to %s without repeating writes", (step) => {
  const { api, state } = repository();
  const disconnect = (path, request) => {
    const response = api(path, request);
    if (request?.method + " " + path === step) throw new Error("Disconnected");
    return response;
  };
  expect(() => publishRelease(disconnect, info)).toThrow("Disconnected");
  expect(state.latest.id).toBe(step.startsWith("PATCH") ? 42 : 16);
  publishRelease(api, info);
  publishRelease(api, info);
  expect(state.writes).toEqual(writes);
});

it.each([
  { tag: { object: { sha: "other" } } },
  { head: "other" },
  { latest: { tag_name: "wagent-build-18" } },
  { latest: { tag_name: "other-channel" } },
])("rejects conflicting remote state before any write (%j)", (change) => {
  const { api, state } = repository();
  Object.assign(state, change);
  expect(() => publishRelease(api, info)).toThrow(/another commit|exact build|newer release/);
  expect(state.writes).toEqual([]);
});

it("retries only an abandoned empty starter belonging to the draft author", ({
  onTestFinished,
}) => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-01-01T12:00:00Z") });
  onTestFinished(() => vi.useRealTimers());
  const { api, state } = repository();
  const interrupted = (path, request) => {
    if (request?.file) throw new Error("Bad Gateway");
    return api(path, request);
  };
  expect(() => publishRelease(interrupted, info)).toThrow("Bad Gateway");
  const starter = {
    updated_at: "2026-01-01T11:29:00Z",
    id: 91,
    name: files[0].name,
    state: "starter",
    size: 0,
    uploader: { id: 5 },
  };
  state.writes.length = 0;
  for (const change of [
    { updated_at: "2026-01-01T11:31:00Z" },
    { size: 1 },
    { uploader: { id: 6 } },
    { name: "other" },
    { state: "uploaded" },
  ]) {
    state.draft.assets = [{ ...starter, ...change }];
    expect(() => publishRelease(api, info)).toThrow("asset");
    expect(state.writes).toEqual([]);
  }
  state.draft.assets = [starter];
  state.draft.author.id = 6;
  expect(() => publishRelease(api, info)).toThrow("draft differs");
  expect(state.writes).toEqual([]);
  state.draft.author.id = 5;
  const renamed = (path, request) => {
    if (path === "/releases/42") state.draft.assets = [{ ...starter, name: files[1].name }];
    return api(path, request);
  };
  expect(() => publishRelease(renamed, info)).toThrow("changed during retry");
  expect(state.writes).toEqual([]);
  state.draft.assets = [starter];
  publishRelease(api, info);
  expect(state.writes[0]).toBe("DELETE /releases/assets/91");
  expect(state.latest.tag_name).toBe(tag);
});

it.each(["digest", "size", "tag", "latest", "notes", "missing"])(
  "leaves the draft unpublished if %s changes during upload",
  (change) => {
    const { api, state } = repository();
    const race = (path, request) => {
      const result = api(path, request);
      if (request?.file?.name === "latest.json") {
        if (change === "digest") result.digest = "sha256:wrong";
        if (change === "size") state.draft.assets[0].size = 0;
        if (change === "tag") state.tag.object.sha = "different";
        if (change === "latest") state.latest = { id: 18, tag_name: "wagent-build-18" };
        if (change === "notes") state.draft.body = "Edited";
        if (change === "missing") state.draft.assets.shift();
      }
      return result;
    };
    expect(() => publishRelease(race, info)).toThrow(/verification|asset|changed|draft differs/);
    expect(state.writes).not.toContain("PATCH /releases/42");
    expect(state.draft.draft).toBe(true);
  },
);
