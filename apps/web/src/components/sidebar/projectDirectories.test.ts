import { expect, it } from "vite-plus/test";
import { assignProject, projectTree, removeDirectory } from "./projectDirectories";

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
