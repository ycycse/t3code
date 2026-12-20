import { readNote, writeNote } from "./files";
import { create } from "zustand";
import { randomUUID } from "../../lib/utils";
import { excerpt, type Note, type Source } from "./model";

interface Notebook {
  page: "closed" | "list" | "editor" | "todos";
  selected: string | null;
  notes: Note[];
  ready: boolean;
  pending: number;
  error: boolean;
  capture: { text: string; fromThread: boolean } | null;
  folder: string;
  line: number | null;
  fileError: boolean;
  expanded: boolean;
}

export const useNotebook = create<Notebook>(() => ({
  page: "closed",
  selected: null,
  notes: [],
  ready: false,
  pending: 0,
  error: false,
  capture: null,
  folder: "",
  line: null,
  fileError: false,
  expanded: false,
}));

let database: IDBDatabase | undefined;
let loading = false;
function failed() {
  useNotebook.setState({ error: true });
}

export function loadNotes() {
  if (loading) return;
  loading = true;
  try {
    const request = indexedDB.open("t3code:personal-notes", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("notes", { keyPath: "id" });
    request.onerror = failed;
    request.onsuccess = () => {
      database = request.result;
      const read = database.transaction("notes").objectStore("notes").getAll();
      read.onerror = failed;
      read.onsuccess = () => void initialize(read.result);
    };
  } catch {
    failed();
  }
}

function fileFailed() {
  useNotebook.setState({ fileError: true });
}

async function initialize(original: Note[]) {
  const notes = await Promise.all(
    original.map(async (n) => {
      try {
        return await readNote(n);
      } catch {
        unsynced.add(n.id);
        fileFailed();
        return n;
      }
    }),
  );
  useNotebook.setState({ notes, ready: true });
  for (const [index, note] of notes.entries()) {
    if (note !== original[index]) changeNote(note.id, (n) => ({ ...n }));
    else if (window.desktopBridge?.noteFile) syncFile(note);
  }
}

const unsynced = new Set<string>();
const files = new Map<string, Promise<void>>();
function syncFile(note: Note, remove = false) {
  if (!window.desktopBridge?.noteFile || unsynced.has(note.id)) return;
  const next = (files.get(note.id) ?? Promise.resolve())
    .then(async () => {
      // Coalesce keystrokes waiting behind an earlier write.
      if (
        !remove &&
        useNotebook.getState().notes.find((n) => n.id === note.id)?.revision !== note.revision
      )
        return;
      await writeNote(note, remove);
    })
    .catch(() => {
      unsynced.add(note.id);
      fileFailed();
    });
  files.set(note.id, next);
  void next.then(() => {
    if (files.get(note.id) === next) files.delete(note.id);
  });
}

// One transaction per edited note. A stale second window must not overwrite newer text.
function persist(note: Note, previous?: string, remove = false) {
  if (!database) return;
  useNotebook.setState((s) => ({ pending: s.pending + 1 }));
  try {
    const tx = database.transaction("notes", "readwrite");
    tx.oncomplete = () => {
      syncFile(note, remove);
      useNotebook.setState((s) => ({
        pending: s.pending - 1,
        ...(remove && { notes: s.notes.filter((n) => n.id !== note.id) }),
        ...(remove && s.selected === note.id && { selected: null, page: "list" as const }),
      }));
    };
    tx.onabort = () => useNotebook.setState((s) => ({ pending: s.pending - 1, error: true }));
    const store = tx.objectStore("notes");
    const read = store.get(note.id);
    read.onsuccess = () => {
      if (read.result?.revision !== previous) {
        tx.abort();
        return;
      }
      if (remove) store.delete(note.id);
      else store.put(note);
    };
  } catch {
    useNotebook.setState((s) => ({ pending: s.pending - 1, error: true }));
  }
}

export function createNote(folder: string, source?: Source, text = ""): Note {
  const note: Note = {
    id: randomUUID(),
    title: "",
    folder,
    body: text ? excerpt(text) + "\n\n" : "",
    tasks: [],
    updated: Date.now(),
    revision: randomUUID(),
    ...(source ? { sources: [source] } : {}),
  };
  useNotebook.setState((s) => ({ notes: [note, ...s.notes] }));
  persist(note);
  return note;
}

export function changeNote(id: string, edit: (note: Note) => Note) {
  const { notes } = useNotebook.getState();
  const old = notes.find((n) => n.id === id);
  if (!old) return;
  const changed = edit(old);
  if (changed === old) return;
  const note = { ...changed, revision: randomUUID(), updated: Date.now() };
  useNotebook.setState({ notes: notes.map((n) => (n === old ? note : n)) });
  persist(note, old.revision);
}

export function deleteNote(id: string) {
  const { notes, error } = useNotebook.getState();
  const note = notes.find((n) => n.id === id);
  if (!note || error) return;
  persist(note, note.revision, true);
}

export function closeNotes() {
  useNotebook.setState({ page: "closed", capture: null, expanded: false });
}

export function openNotes(text?: string, fromThread = false) {
  const { page, selected } = useNotebook.getState();
  if (text !== undefined) useNotebook.setState({ page: "editor", capture: { text, fromThread } });
  else if (page === "closed") useNotebook.setState({ page: selected ? "editor" : "list" });
  else closeNotes();
}

export function showNote(selected: string, line: number | null = null) {
  const folder = useNotebook.getState().notes.find((n) => n.id === selected)?.folder ?? "";
  useNotebook.setState({ page: "editor", selected, capture: null, folder, line });
}
