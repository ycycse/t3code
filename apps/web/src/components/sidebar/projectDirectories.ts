import * as Schema from "effect/Schema";
import { useLocalStorage } from "../../hooks/useLocalStorage";

const Directories = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    parent: Schema.String,
    collapsed: Schema.Boolean,
    projects: Schema.Array(Schema.String),
  }),
);
export type ProjectDirectories = typeof Directories.Type;
export type ProjectDirectory = ProjectDirectories[number];

// Prior builds stored one key per (directory, workgroup). Keep the first manual
// location when those entries coalesce. Disconnected accounts remain untouched.
export function resolveDirectoryProjects(
  dirs: ProjectDirectories,
  resolveProjectKey: ((key: string) => string) | undefined,
): ProjectDirectories {
  if (!resolveProjectKey) return dirs;
  const assigned = new Set<string>();
  return dirs.map((dir) => ({
    ...dir,
    projects: dir.projects.flatMap((key) => {
      const project = resolveProjectKey(key);
      if (assigned.has(project)) return [];
      assigned.add(project);
      return [project];
    }),
  }));
}

export function useProjectDirectories(resolveProjectKey: ((key: string) => string) | undefined) {
  const [saved, save] = useLocalStorage("sidebar.project-directories", [], Directories);
  return [resolveDirectoryProjects(saved, resolveProjectKey), save] as const;
}

export function assignProject(dirs: ProjectDirectories, project: string, parent: string) {
  return dirs.map((dir) => {
    const projects = dir.projects.filter((key) => key !== project);
    if (dir.id === parent) projects.push(project);
    return { ...dir, projects };
  });
}

// Removing a directory promotes its contents one level. Unknown project keys
// can belong to a disconnected account and must survive other edits.
export function removeDirectory(dirs: ProjectDirectories, target: ProjectDirectory) {
  return dirs
    .filter((dir) => dir.id !== target.id)
    .map((dir) => {
      if (dir.id === target.parent)
        return { ...dir, projects: [...dir.projects, ...target.projects] };
      if (dir.parent === target.id) return { ...dir, parent: target.parent };
      return dir;
    });
}

export function directoryPath(dirs: ProjectDirectories, directory: ProjectDirectory) {
  const path: ProjectDirectory[] = [];
  let current: ProjectDirectory | undefined = directory;
  while (current && !path.includes(current)) {
    path.unshift(current);
    const parent: string = current.parent;
    current = dirs.find((dir) => dir.id === parent);
  }
  return path;
}

export function projectTree<F extends { group: { projectKey: string } }>(
  dirs: ProjectDirectories,
  folders: readonly F[],
  scoped: boolean,
) {
  type Row = { depth: number; parent: string } & ({ directory: ProjectDirectory } | { folder: F });
  const rows: Row[] = [];
  const hidden = new Set<string>();
  const byKey = new Map(folders.map((folder) => [folder.group.projectKey, folder]));
  const seen = new Set<string>();
  const visit = (parent: string, depth: number, closed: string) => {
    for (const directory of dirs) {
      if (directory.parent !== parent || seen.has(directory.id)) continue;
      seen.add(directory.id);
      if (!closed) rows.push({ directory, depth, parent });
      else hidden.add("dir:" + directory.id);
      const collapsed = closed || (directory.collapsed ? "dir:" + directory.id : "");
      visit(directory.id, depth + 1, collapsed);
      for (const key of directory.projects) {
        const folder = byKey.get(key);
        if (!folder) continue;
        byKey.delete(key);
        if (collapsed) hidden.add("folder:" + key);
        else rows.push({ folder, depth: depth + 1, parent: directory.id });
      }
    }
  };
  // An explicit filter reveals matches without mutating the all-projects tree.
  if (!scoped) visit("", 0, "");
  for (const folder of byKey.values()) rows.push({ folder, depth: 0, parent: "" });
  return { rows, hidden };
}
