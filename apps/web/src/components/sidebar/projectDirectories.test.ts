import { expect, it } from "vite-plus/test";
import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { groupSidebarThreadsByProject } from "../Sidebar.logic";
import { projectCatalog, wagentProjectKey } from "../wagent/adapter";
import {
  assignProject,
  listProjectGroups,
  projectTree,
  removeDirectory,
  resolveDirectoryProjects,
} from "./projectDirectories";

const root = { id: "a", name: "Work", parent: "", projects: ["offline"], collapsed: false };
const child = { id: "b", name: "Research", parent: "a", projects: ["remote"], collapsed: false };
const folders = ["local", "remote", "other"].map((projectKey) => ({ group: { projectKey } }));

it("hides descendants together while keeping unassigned projects visible and searchable", () => {
  const dirs = assignProject([root, child], "local", "b");
  const { rows, hidden } = projectTree(dirs, folders, false);
  expect(
    rows.map((row) => ("directory" in row ? row.directory.name : row.folder.group.projectKey)),
  ).toEqual(["Work", "Research", "remote", "local", "other"]);
  expect(hidden.size).toBe(0);
  const closed = [{ ...root, collapsed: true }, dirs[1]!];
  expect(projectTree(closed, folders, false).rows).toHaveLength(2);
  expect(projectTree(closed, folders, false).hidden.has("folder:remote")).toBe(true);
  expect(projectTree(closed, folders.slice(1, 2), true).rows).toEqual([
    { folder: folders[1], depth: 0, parent: "" },
  ]);
});

it("promotes child folders and preserves offline assignments across moves and removal", () => {
  const dirs = assignProject([root, child], "remote", "a");
  expect(dirs[0]?.projects).toEqual(["offline", "remote"]);
  expect(dirs[1]?.projects).toEqual([]);
  expect(removeDirectory([root, child], child)[0]?.projects).toEqual(["offline", "remote"]);
  expect(removeDirectory([root, child], root)[0]?.parent).toBe("");
  expect(
    projectTree([root, { ...child, parent: "b" }], folders, false).rows.filter(
      (row) => "folder" in row,
    ),
  ).toHaveLength(3);
});

it("keeps the first manual folder for a merged workgroup and preserves disconnected projects", () => {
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
  const resolve = (key: string) => wagentProjectKey("user", key);
  const current = resolve("user:" + catalog.projects[0]!.project.id);
  const offline = "other:wagent-old:id%3Alab%3A1";
  const dirs = [
    { ...root, projects: [offline, "user:wagent-old:id%3Alab%3A1"] },
    { ...child, projects: ["user:wagent-%2Fnew%3Arepo:id%3Alab%3A1", "user:wagent-ungrouped"] },
  ];
  const merged = resolveDirectoryProjects(dirs, resolve);
  expect(merged.map((d) => d.projects)).toEqual([[offline, current], ["user:wagent-ungrouped"]]);
  expect(resolveDirectoryProjects(merged, resolve)).toEqual(merged);
  expect(resolveDirectoryProjects(dirs, undefined)).toBe(dirs);
});

it("mixes only direct members in input order without losing their original environment or placement", () => {
  const group = (key: string) => ({
    projectKey: key,
    memberProjectRefs: [
      { environmentId: EnvironmentId.make(key), projectId: ProjectId.make("repo") },
    ],
  });
  const local = group("local");
  const remote = group("remote");
  const other = group("other");
  const groups = [local, remote, other];
  const dirs = [root, { ...child, combined: true, projects: ["remote", "offline-team", "local"] }];
  const mixed = listProjectGroups(groups, dirs);
  const active = [local, remote, other, local].map((g, i) => ({
    ...g.memberProjectRefs[0]!,
    id: i,
  }));
  const buckets = groupSidebarThreadsByProject(mixed, active, () => true);
  const view = projectTree(dirs, buckets, false);
  expect(
    view.rows.map((row) => ("folder" in row ? row.folder.group.projectKey : row.directory.name)),
  ).toEqual(["Work", "dir:b", "other"]);
  const combined = buckets.find((f) => f.group.projectKey === "dir:b")!;
  expect(combined.threads).toEqual([active[0], active[1], active[3]]);
  expect(view.combinedParents.get("folder:local")).toBe("dir:b");
  const closed = projectTree([{ ...root, collapsed: true }, dirs[1]!], buckets, false);
  expect(closed.hidden.has("dir:b")).toBe(true);
  expect(closed.rows).toHaveLength(2);
  const offline = listProjectGroups([local, other], dirs);
  expect(offline.find((g) => g.projectKey === "dir:b")?.memberProjectRefs).toEqual(
    local.memberProjectRefs,
  );
  const separate = [root, { ...dirs[1]!, combined: false }];
  const restored = projectTree(
    separate,
    groupSidebarThreadsByProject(listProjectGroups(groups, separate), active, () => true),
    false,
  );
  expect(restored.combinedParents.size).toBe(0);
  expect(
    restored.rows.map((row) =>
      "folder" in row ? row.folder.group.projectKey : row.directory.name,
    ),
  ).toEqual(["Work", "Research", "remote", "local", "other"]);
  expect(dirs[1]!.projects).toEqual(["remote", "offline-team", "local"]);
});
