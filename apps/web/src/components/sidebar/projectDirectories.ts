import * as Schema from "effect/Schema";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import {
  readLocalStorageValue,
  writeLocalStorageValue,
  useLocalStorage,
} from "../../hooks/useLocalStorage";

const LegacyDirectories = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    parent: Schema.String,
    collapsed: Schema.Boolean,
    combined: Schema.optionalKey(Schema.Boolean),
    projects: Schema.Array(Schema.String),
  }),
);
const Project = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  parent: Schema.String,
  collapsed: Schema.optionalKey(Schema.Boolean),
  sources: Schema.Array(Schema.String),
  preferred: Schema.optionalKey(Schema.String),
  icon: Schema.optionalKey(Schema.String),
});
const Layout = Schema.Struct({
  projects: Schema.Array(Project),
  owners: Schema.Record(Schema.String, Schema.String),
  order: Schema.Record(Schema.String, Schema.Array(Schema.String)),
});
export const sameProjectLayout = Schema.toEquivalence(Layout);
export type ProjectLayout = typeof Layout.Type;
export type SidebarProject = typeof Project.Type;
type Session = { environmentId: EnvironmentId; id: ThreadId; projectId: string };

export function sidebarSessionKey(
  thread: Pick<Session, "environmentId" | "id">,
  remoteId: EnvironmentId | undefined,
  account: string | null,
) {
  return thread.environmentId === remoteId
    ? "remote:" + (account ?? remoteId) + ":" + thread.id
    : scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
}

// A combined folder owned the source's conversations directly. An ordinary
// folder had separate children, including sources that may currently be offline.
export function migrateProjects(legacy: typeof LegacyDirectories.Type): ProjectLayout {
  const projects: SidebarProject[] = [];
  for (const dir of legacy) {
    const id = "dir:" + dir.id;
    projects.push({
      id,
      name: dir.name,
      parent: dir.parent ? "dir:" + dir.parent : "",
      collapsed: dir.collapsed,
      sources: dir.combined ? dir.projects : [],
    });
    if (!dir.combined) {
      for (const key of dir.projects)
        projects.push({ id: "folder:" + key, name: "", parent: id, sources: [key] });
    }
  }
  return { projects, owners: {}, order: {} };
}

const storageKey = "sidebar.project-layout.v2";
const legacyKey = "sidebar.project-directories";

export function hasProjectLayout(layout: ProjectLayout) {
  return layout.projects.length > 0 || Object.keys(layout.owners).length > 0;
}

export function readProjectLayout() {
  return readLocalStorageValue(
    storageKey,
    migrateProjects(readLocalStorageValue(legacyKey, [], LegacyDirectories)),
    Layout,
  );
}

export function carryDraftProject(from: string, to: string) {
  if (from === to) return;
  const layout = readProjectLayout();
  const parent = layout.owners[from];
  if (parent !== undefined)
    writeLocalStorageValue(storageKey, assignSession(layout, to, parent), layout, Layout);
}

// On login, collapse older per-directory WAgent aliases into a workgroup. Normalize
// persisted references as well as the view so the next move edits the original node.
export function resolveProjectLayout(
  layout: ProjectLayout,
  resolve?: (key: string) => string,
): ProjectLayout {
  if (!resolve) return layout;
  const assigned = new Set<string>();
  const row = (key: string) =>
    key.startsWith("folder:") ? "folder:" + resolve(key.slice(7)) : key;
  const projects: SidebarProject[] = [];
  for (const p of layout.projects) {
    const sources = p.sources.map(resolve).filter((key) => {
      if (assigned.has(key)) return false;
      assigned.add(key);
      return true;
    });
    if (!sources.length && p.id.startsWith("folder:")) continue;
    projects.push({ ...p, id: row(p.id), parent: row(p.parent), sources });
  }
  const owners = Object.fromEntries(
    Object.entries(layout.owners).map(([key, id]) => [key, row(id)]),
  );
  const order = Object.fromEntries(
    Object.entries(layout.order).map(([id, list]) => [row(id), list.map(row)]),
  );
  return { projects, owners, order };
}

export function useProjectLayout(resolve?: (key: string) => string) {
  const [legacy] = useLocalStorage(legacyKey, [], LegacyDirectories);
  const [layout, save] = useLocalStorage(storageKey, migrateProjects(legacy), Layout);
  return [
    resolveProjectLayout(layout, resolve),
    (update: ProjectLayout | ((current: ProjectLayout) => ProjectLayout)) =>
      save((current) =>
        typeof update === "function" ? update(resolveProjectLayout(current, resolve)) : update,
      ),
  ] as const;
}

export function projectPath(projects: readonly SidebarProject[], id: string) {
  const path: SidebarProject[] = [];
  let node = projects.find((p) => p.id === id);
  while (node && !path.includes(node)) {
    path.unshift(node);
    const parent = node.parent;
    node = projects.find((p) => p.id === parent);
  }
  return path;
}

// IDs of automatic projects deliberately match existing navigation and tmux anchors.
export function projectIndex(layout: ProjectLayout, groups: readonly SidebarProjectSnapshot[]) {
  const bySource = new Map<string, string>();
  const byId = new Map<string, SidebarProject>();
  const byKey = new Map(groups.map((g) => [g.projectKey, g]));
  for (const stored of layout.projects) {
    const { id, sources } = stored;
    for (const key of sources) bySource.set(key, id);
    const source = byKey.get(sources[0] ?? "");
    if (id.startsWith("folder:") && !source) continue;
    const name = stored.name || source?.displayName;
    if (name) byId.set(id, { ...stored, name });
  }
  const byRef = new Map<string, string>();
  const automatic = new Map<string, SidebarProjectSnapshot>();
  for (const group of groups) {
    const key = group.projectKey;
    const id = bySource.get(key) ?? (group.isScratch ? "" : "folder:" + key);
    if (id && !byId.has(id))
      byId.set(id, { id, name: group.displayName, parent: "", sources: [key] });
    bySource.set(key, id);
    if (id.startsWith("folder:")) automatic.set(id, group);
    for (const ref of group.memberProjectRefs)
      byRef.set(ref.environmentId + ":" + ref.projectId, id);
  }
  const projects = [...byId.values()];
  const parentOf = (key: string, fallback: string) => {
    const id = layout.owners[key] ?? fallback;
    return byId.has(id) ? id : "";
  };
  const owner = (thread: Pick<Session, "environmentId" | "projectId">, key: string) =>
    parentOf(key, byRef.get(thread.environmentId + ":" + thread.projectId) ?? "");
  const choices = projects.filter((p) => !automatic.get(p.id)?.archived);
  return { projects, choices, byId, bySource, automatic, owner, parentOf };
}
export type ProjectIndex = ReturnType<typeof projectIndex>;

export function saveProject(layout: ProjectLayout, project: SidebarProject): ProjectLayout {
  const found = layout.projects.some((p) => p.id === project.id);
  return {
    ...layout,
    projects: found
      ? layout.projects.map((p) => (p.id === project.id ? project : p))
      : [...layout.projects, project],
  };
}

export function removeProject(layout: ProjectLayout, target: SidebarProject): ProjectLayout {
  const { parent, id } = target;
  const projects = layout.projects
    .filter((p) => p.id !== id)
    .map((p) => (p.parent === id ? { ...p, parent } : p));
  // Restoring source projects also restores any terminal anchors they used before merging.
  for (const source of target.sources)
    projects.push({ id: "folder:" + source, name: "", parent, sources: [source] });
  const owners = Object.fromEntries(
    Object.entries(layout.owners).map(([key, value]) => [key, value === id ? parent : value]),
  );
  const order = { ...layout.order };
  delete order[id];
  return { projects, owners, order };
}

export function orderRows<T>(
  rows: readonly T[],
  order: readonly string[] | undefined,
  key: (row: T) => string,
) {
  if (!order?.length) return rows;
  const rank = new Map(order.map((id, i) => [id, i]));
  return rows.toSorted(
    (a, b) => (rank.get(key(a)) ?? order.length) - (rank.get(key(b)) ?? order.length),
  );
}

export type ProjectDrop = { parent: string; anchor: string; side: "before" | "after" | "inside" };
export function moveProjectRows(
  layout: ProjectLayout,
  index: ProjectIndex,
  ids: readonly string[],
  target: ProjectDrop,
  siblings: readonly string[],
) {
  const { parent, anchor, side } = target;
  const moving = new Set(ids);
  if (
    !ids.length ||
    (parent && !index.byId.has(parent)) ||
    moving.has(anchor) ||
    projectPath(index.projects, parent).some((p) => moving.has(p.id))
  )
    return layout;
  let next = layout;
  const owners = { ...layout.owners };
  for (const id of ids) {
    const node = index.byId.get(id);
    if (node) {
      const saved = layout.projects.find((p) => p.id === id);
      next = saveProject(next, { ...node, name: saved?.name ?? "", parent });
    } else owners[id] = parent;
  }
  const order = { ...layout.order };
  for (const [key, list] of Object.entries(order))
    order[key] = list.filter((id) => !moving.has(id));
  const visible = siblings.filter((id) => !moving.has(id));
  const at = side === "inside" ? 0 : visible.indexOf(anchor);
  if (at < 0) return layout;
  visible.splice(at + Number(side === "after"), 0, ...ids);
  // Keep the saved positions of currently hidden or disconnected siblings.
  const keys = new Set(visible);
  const merged: string[] = [];
  let cursor = 0;
  for (const id of order[parent] ?? []) {
    if (!keys.has(id)) merged.push(id);
    else if (cursor < visible.length) merged.push(visible[cursor++]!);
  }
  order[parent] = [...merged, ...visible.slice(cursor)];
  const projects = next.projects.map((p) =>
    p.id === parent && p.collapsed ? { ...p, collapsed: false } : p,
  );
  return { ...next, projects, owners, order };
}

export function assignSession(
  layout: ProjectLayout,
  key: string,
  parent: string,
  preferred?: string,
) {
  const next = { ...layout, owners: { ...layout.owners, [key]: parent } };
  return preferred
    ? {
        ...next,
        projects: next.projects.map((p) =>
          p.id === parent && !p.preferred ? { ...p, preferred } : p,
        ),
      }
    : next;
}

export function projectScope(index: ProjectIndex, selected: readonly string[]) {
  if (!selected.length) return null;
  const ids = new Set(selected);
  const included = new Set<string>();
  for (const p of index.projects) {
    if (projectPath(index.projects, p.id).some((a) => ids.has(a.id))) included.add(p.id);
  }
  return included;
}

export function projectTree<T extends Session>(input: {
  index: ProjectIndex;
  layout: ProjectLayout;
  threads: readonly T[];
  key: (thread: T) => string;
  scope: ReadonlySet<string> | null;
  collapsed: (project: SidebarProject) => boolean;
  terminalParents?: readonly string[];
  limit: number;
  showAll: ReadonlySet<string>;
  active: string | null;
}) {
  const { index, layout, threads, key, scope, collapsed } = input;
  const buckets = new Map<string, T[]>();
  const keep = new Set(layout.projects.map((p) => p.id));
  for (const parent of input.terminalParents ?? []) keep.add(parent);
  for (const thread of threads) {
    const id = key(thread);
    const parent = index.owner(thread, id);
    // Keep the source available as a drop target after its last thread moves out.
    if (id in layout.owners) keep.add(index.owner(thread, ""));
    const bucket = buckets.get(parent) ?? [];
    bucket.push(thread);
    buckets.set(parent, bucket);
  }
  const children = new Map<string, SidebarProject[]>();
  const visible = new Set<string>();
  for (const [key, id] of Object.entries(layout.owners))
    if (key.startsWith("terminal:")) keep.add(id);
  for (const p of index.projects) {
    if (scope && !scope.has(p.id)) continue;
    const parent = index.byId.has(p.parent) && (!scope || scope.has(p.parent)) ? p.parent : "";
    const list = children.get(parent) ?? [];
    list.push(p);
    children.set(parent, list);
    const source = index.automatic.get(p.id);
    if (
      scope ||
      !source ||
      (source.pinned && !source.archived) ||
      buckets.has(p.id) ||
      keep.has(p.id)
    ) {
      for (const node of projectPath(index.projects, p.id)) visible.add(node.id);
    }
  }
  const seen = new Set<string>();
  const folders = new Map<
    string,
    {
      project: SidebarProject | null;
      collapsed: boolean;
      threads: readonly T[];
      hiddenThreads: readonly T[];
      canShowLess: boolean;
      children: readonly SidebarProject[];
    }
  >();
  const visit = (project: SidebarProject | null) => {
    const id = project?.id ?? "";
    if (seen.has(id)) return;
    seen.add(id);
    const closed = project !== null && collapsed(project);
    const rows = orderRows(buckets.get(id) ?? [], layout.order[id], key);
    const hidden = closed
      ? rows
      : project
        ? rows.slice(input.limit).filter((t) => key(t) !== input.active)
        : [];
    const showAll = !closed && input.showAll.has(id);
    const excluded = new Set(showAll ? [] : hidden);
    const nested = closed ? [] : (children.get(id) ?? []).filter((p) => visible.has(p.id));
    folders.set(id, {
      project,
      collapsed: closed,
      threads: rows.filter((t) => !excluded.has(t)),
      hiddenThreads: showAll ? [] : hidden,
      canShowLess: showAll && hidden.length > 0,
      children: nested,
    });
    for (const child of nested) visit(child);
  };
  visit(null);
  const ordered: T[] = [];
  function collect(parent: string) {
    const folder = folders.get(parent);
    if (!folder) return;
    const items = [...folder.threads.map((t) => ({ id: key(t), thread: t })), ...folder.children];
    for (const row of orderRows(items, layout.order[parent], (r) => r.id)) {
      if ("thread" in row) ordered.push(row.thread);
      else collect(row.id);
    }
  }
  collect("");
  return { folders, ordered };
}
