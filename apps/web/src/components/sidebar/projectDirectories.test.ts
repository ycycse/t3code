import { expect, it } from "vite-plus/test";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { projectCatalog, wagentProjectKey } from "../wagent/adapter";
import { wagentFolders } from "../wagent/WagentSidebar";
import {
  assignSession,
  migrateProjects,
  resolveProjectLayout,
  moveProjectRows,
  projectIndex,
  projectScope,
  projectTree,
  removeProject,
  sidebarSessionKey,
} from "./projectDirectories";

const root = { id: "a", name: "Research", parent: "", projects: ["offline"], collapsed: false };
const child = {
  id: "b",
  name: "Training",
  parent: "a",
  projects: [],
  collapsed: false,
  combined: true,
};

it("preserves separate and merged projects across a login and coalesces old workgroup keys only for their owner", () => {
  const catalog = projectCatalog("login", {
    projects: [
      {
        id: "/new:repo",
        name: "repo",
        path: "/new:repo",
        sessions: [{ id: "s", title: "Test", archived: false, wagentWorkspaceId: "lab:1" }],
      },
    ],
  });
  const { folders, resolveProjectKey } = wagentFolders(catalog, "user");
  const old = "user:wagent-old:id%3Alab%3A1";
  const layout = migrateProjects([
    root,
    {
      ...child,
      projects: [old, "user:wagent-%2Fnew%3Arepo:id%3Alab%3A1", "other:wagent-old:id%3Alab%3A1"],
    },
  ]);
  const offline = projectIndex(layout, []);
  expect(offline.byId.has("dir:b")).toBe(true);
  const index = projectIndex(resolveProjectLayout(layout, resolveProjectKey), folders);
  const current = wagentProjectKey("user", old);
  expect(index.byId.get("dir:b")?.sources).toEqual([current, "other:wagent-old:id%3Alab%3A1"]);
  expect(index.owner(catalog.rows[0]!.thread, "")).toBe("dir:b");
  expect(index.byId.has("folder:" + current)).toBe(false);
  const separate = resolveProjectLayout(
    migrateProjects([{ ...root, projects: [old] }, child]),
    resolveProjectKey,
  );
  const id = "folder:" + current;
  const moved = moveProjectRows(
    separate,
    projectIndex(separate, folders),
    [id],
    { parent: "dir:b", anchor: "dir:b", side: "inside" },
    [],
  );
  expect(
    projectIndex(resolveProjectLayout(moved, resolveProjectKey), folders).byId.get(id)?.parent,
  ).toBe("dir:b");
  const session = catalog.rows[0]!.thread;
  const unassigned = assignSession(moved, "s", "");
  const after = projectIndex(unassigned, folders);
  expect(after.owner(session, "s")).toBe("");
  expect(after.owner(session, "sibling")).toBe(id);
  const terminal = assignSession(migrateProjects([]), "terminal:host:workspace:id", id);
  const tree = projectTree({
    index: projectIndex(terminal, folders),
    layout: terminal,
    threads: [],
    key: () => "",
    scope: null,
    collapsed: () => false,
    limit: 3,
    active: null,
    showAll: new Set(),
  });
  expect(tree.folders.has(id)).toBe(true);
  expect(layout.projects.find((p) => p.id === "folder:offline")?.parent).toBe("dir:a");
});

it("moves a selection independently of its execution directory and scopes identical remote session ids to an account", () => {
  const layout = migrateProjects([root, child]);
  const index = projectIndex(layout, []);
  const session = {
    id: ThreadId.make("one"),
    environmentId: EnvironmentId.make("machine"),
    projectId: "same-root",
  };
  const remote = EnvironmentId.make("login");
  const shared = { ...session, environmentId: remote };
  const localKey = sidebarSessionKey(session, remote, "alice");
  const key = sidebarSessionKey(shared, remote, "alice");
  const terminal = "terminal:machine:workspace:a";
  const moved = moveProjectRows(
    layout,
    index,
    [localKey, key, terminal],
    { parent: "dir:b", anchor: "dir:b", side: "inside" },
    [],
  );
  const updated = projectIndex(moved, []);
  expect(updated.owner(session, localKey)).toBe("dir:b");
  expect(updated.parentOf(terminal, "")).toBe("dir:b");
  const login = EnvironmentId.make("reconnected");
  const reconnected = { ...shared, environmentId: login };
  expect(updated.owner(reconnected, sidebarSessionKey(reconnected, login, "alice"))).toBe("dir:b");
  expect(updated.owner(reconnected, sidebarSessionKey(reconnected, login, "bob"))).toBe("");
  expect(updated.owner(session, "machine:two")).toBe("");
  const tree = projectTree({
    index: updated,
    layout: moved,
    threads: [session, shared],
    key: (t) => sidebarSessionKey(t, remote, "alice"),
    scope: projectScope(updated, ["dir:a"]),
    collapsed: () => false,
    limit: 3,
    showAll: new Set(),
    active: null,
  });
  expect(tree.folders.get("dir:b")?.threads).toEqual([session, shared]);
  const reordered = moveProjectRows(
    moved,
    updated,
    [key],
    { parent: "dir:b", anchor: localKey, side: "before" },
    [localKey, key, terminal],
  );
  expect(reordered.order["dir:b"]).toEqual([key, localKey, terminal]);
  const top = moveProjectRows(
    reordered,
    updated,
    [localKey],
    { parent: "", anchor: "", side: "inside" },
    [],
  );
  expect(projectIndex(top, []).owner(session, localKey)).toBe("");
  expect(top.owners[key]).toBe("dir:b");
});

it("rejects ancestor drops, hides descendants on collapse, and promotes the contents on removal", () => {
  const layout = assignSession(migrateProjects([root, child]), "machine:one", "dir:b");
  const index = projectIndex(layout, []);
  expect(
    moveProjectRows(
      layout,
      index,
      ["dir:a"],
      { anchor: "dir:b", parent: "dir:b", side: "inside" },
      [],
    ),
  ).toBe(layout);
  const tree = projectTree({
    index,
    layout,
    threads: [],
    key: () => "",
    scope: null,
    collapsed: () => true,
    limit: 3,
    active: null,
    showAll: new Set(),
  });
  expect(tree.folders.has("dir:b")).toBe(false);
  const removed = removeProject(layout, index.byId.get("dir:b")!);
  expect(removed.owners["machine:one"]).toBe("dir:a");
  expect(removeProject(layout, index.byId.get("dir:a")!).projects.map((p) => p.parent)).toEqual([
    "",
    "",
  ]);
});
