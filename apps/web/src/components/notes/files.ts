import * as Schema from "effect/Schema";
import {
  getLocalStorageItem,
  removeLocalStorageItem,
  setLocalStorageItem,
} from "../../hooks/useLocalStorage";
import { editBody, type Note } from "./model";

// The body is plain Markdown. Links, schedules and the recovery copy stay in IndexedDB.
const Stamp = Schema.Struct({ path: Schema.String, hash: Schema.String, revision: Schema.String });
const key = (id: string) => "notes.file." + id;
// A window may only replace the version it actually read. Do not use a newer
// stamp from a different window to authorize a write from this one.
const seen = new Map<string, typeof Stamp.Type>();

export function markdown(note: Note) {
  return (note.title ? "# " + note.title + "\n\n" : "") + note.body;
}

export function notePath(note: Note) {
  const name = note.title
    .replace(/[\\/:*?"<>|\x00-\x1f]/gu, "_")
    .replace(/^[.\s]+/u, "")
    .trim();
  return (
    (note.folder ? note.folder + "/" : "") +
    (Array.from(name).slice(0, 42).join("") || "Note") +
    "--" +
    note.id +
    ".md"
  );
}

export async function readNote(note: Note) {
  const previous = getLocalStorageItem(key(note.id), Stamp);
  const bridge = window.desktopBridge?.noteFile;
  if (!bridge || !previous) return note;
  const result = await bridge({ op: "read", path: previous.path });
  if (result.type !== "file" || result.text === undefined) throw new Error("Missing note file");
  if (result.hash === previous.hash) {
    seen.set(note.id, previous);
    return note;
  }
  // After an interrupted write, only import an external edit if it can't lose local edits.
  if (previous.revision !== note.revision && result.text !== markdown(note))
    throw new Error("Note conflict");
  const text = result.text.replace(/\r\n?/gu, "\n");
  const heading = /^# ([^\n]*)\n\n/u.exec(text);
  const imported = editBody(
    { ...note, title: heading?.[1] ?? "" },
    text.slice(heading?.[0].length ?? 0),
  );
  // Publish the new stamp only after the imported body commits to IndexedDB.
  seen.set(note.id, { ...previous, hash: result.hash });
  return imported;
}

export async function writeNote(note: Note, remove: boolean) {
  const bridge = window.desktopBridge?.noteFile;
  if (!bridge) return;
  const previous = seen.get(note.id) ?? null;
  if (remove) {
    if (previous && (await bridge({ op: "remove", ...previous })).type !== "ok")
      throw new Error("Note not deleted");
    seen.delete(note.id);
    removeLocalStorageItem(key(note.id));
    return;
  }
  const path = notePath(note);
  if (previous?.revision === note.revision && previous.path === path) return;
  const result = await bridge({ op: "write", path, previous, text: markdown(note) });
  if (result.type !== "file") throw new Error("Note not saved");
  const next = { path, hash: result.hash, revision: note.revision };
  seen.set(note.id, next);
  setLocalStorageItem(key(note.id), next, Stamp);
}
