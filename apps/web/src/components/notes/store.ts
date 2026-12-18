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
  capture: string | null;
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
      read.onsuccess = () => useNotebook.setState({ notes: read.result, ready: true });
    };
  } catch {
    failed();
  }
}

// One transaction per edited note. A stale second window must not overwrite newer text.
function persist(note: Note, previous?: string, remove = false) {
  if (!database) return;
  useNotebook.setState((s) => ({ pending: s.pending + 1 }));
  try {
    const tx = database.transaction("notes", "readwrite");
    tx.oncomplete = () =>
      useNotebook.setState((s) => ({
        pending: s.pending - 1,
        ...(remove && { notes: s.notes.filter((n) => n.id !== note.id) }),
        ...(remove && s.selected === note.id && { selected: null, page: "list" as const }),
      }));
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

export function createNote(project: string, source?: Source, text = "", projectName = ""): Note {
  const note: Note = {
    id: randomUUID(),
    title: "",
    project,
    projectName,
    body: text ? excerpt(text) + "\n\n" : "",
    tasks: [],
    updated: Date.now(),
    revision: randomUUID(),
    ...(source ? { source } : {}),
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

export function openNotes(text?: string) {
  const { page, selected } = useNotebook.getState();
  if (text !== undefined) useNotebook.setState({ page: "editor", capture: text });
  else
    useNotebook.setState({
      page: page === "closed" ? (selected ? "editor" : "list") : "closed",
      capture: null,
    });
}

export function showNote(selected: string) {
  useNotebook.setState({ page: "editor", selected, capture: null });
}
