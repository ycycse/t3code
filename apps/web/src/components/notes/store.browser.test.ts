import { expect, it, vi } from "vite-plus/test";
import { loadNotes, useNotebook, changeNote, createNote } from "./store";

it("preserves newer notes from another window even after a local edit conflict and continued typing", async () => {
  loadNotes();
  await vi.waitFor(() => expect(useNotebook.getState().ready).toBe(true));
  const before = useNotebook.getState();
  const note = createNote("");
  await vi.waitFor(() => expect(useNotebook.getState().pending).toBe(0));
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("t3code:personal-notes", 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  try {
    const snapshot = useNotebook.getState();
    changeNote(note.id, (n) => ({ ...n, title: "newer" }));
    await vi.waitFor(() => expect(useNotebook.getState().pending).toBe(0));
    const newer = useNotebook.getState().notes.find((n) => n.id === note.id);
    useNotebook.setState(snapshot);
    for (const title of ["edit", "more edits"]) {
      changeNote(note.id, (n) => ({ ...n, title }));
      await vi.waitFor(() => expect(useNotebook.getState().pending).toBe(0));
    }
    expect(useNotebook.getState().error).toBe(true);
    expect(useNotebook.getState().notes.find((n) => n.id === note.id)?.title).toBe("more edits");
    const persisted = await new Promise<unknown>((resolve, reject) => {
      const req = db.transaction("notes").objectStore("notes").get(note.id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    expect(persisted).toEqual(newer);
  } finally {
    useNotebook.setState(before);
    const tx = db.transaction("notes", "readwrite");
    tx.objectStore("notes").delete(note.id);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }
});
