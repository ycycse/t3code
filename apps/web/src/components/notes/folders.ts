import type { Note } from "./model";

export const parentOf = (path: string) => path.split("/").slice(0, -1).join("/");
export const leaf = (path: string) => path.split("/").at(-1) ?? "";
const joinFolder = (parent: string, name: string) => (parent ? parent + "/" + name : name);
const containsFolder = (root: string, path: string) => path === root || path.startsWith(root + "/");

export function noteFolders(saved: readonly string[], notes: readonly Note[]) {
  const folders = new Set(saved);
  for (const note of notes) {
    for (let path = note.folder; path; path = parentOf(path)) folders.add(path);
  }
  return [...folders].sort((a, b) => a.localeCompare(b));
}

export function folderChange(
  folders: readonly string[],
  from: string,
  parent: string,
  name: string,
) {
  const to = joinFolder(parent, name.trim());
  if (
    !name.trim() ||
    name.trim().startsWith(".") ||
    /[\\/:*?"<>|\x00-\x1f]/u.test(name) ||
    Array.from(name).length > 50 ||
    (parent && !folders.includes(parent)) ||
    (from && (!folders.includes(from) || containsFolder(from, parent))) ||
    folders.some((path) => path.toLowerCase() === to.toLowerCase())
  )
    return null;
  const move = (path: string) =>
    from && containsFolder(from, path) ? to + path.slice(from.length) : path;
  const next = from ? folders.map(move) : [...folders, to];
  if (next.some((path) => path.split("/").length > 16)) return null;
  return { to, next, move };
}
