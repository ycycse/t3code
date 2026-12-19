import { it, expect } from "vite-plus/test";
import type { NoteFileRequest } from "@t3tools/contracts";
import { stubGlobal } from "../../../test/render";
import { readNote, writeNote, notePath } from "./files";
import type { Note } from "./model";

it("imports an external edit only after local commit and never writes with another window's hash", async () => {
  const note: Note = {
    id: "import",
    title: "old",
    body: "first",
    updated: 1,
    revision: "before",
    tasks: [],
  };
  const path = notePath(note);
  const key = "notes.file." + note.id;
  const original = JSON.stringify({ path, hash: "old", revision: note.revision });
  const calls: Array<typeof NoteFileRequest.Type> = [];
  using _bridge = stubGlobal("desktopBridge", {
    noteFile: async (req: typeof NoteFileRequest.Type) => {
      calls.push(req);
      return req.op === "read"
        ? { type: "file", hash: "external", text: "# external\n\n- [ ] review" }
        : { type: "conflict" };
    },
  });
  try {
    localStorage.setItem(key, original);
    await expect(readNote({ ...note, revision: "interrupted" })).rejects.toThrow("conflict");
    const imported = await readNote(note);
    expect(imported.title).toBe("external");
    expect(imported.tasks[0]?.text).toBe("review");
    expect(localStorage.getItem(key)).toBe(original);
    localStorage.setItem(key, JSON.stringify({ path, hash: "another-window", revision: "other" }));
    await expect(writeNote({ ...imported, revision: "committed" }, false)).rejects.toThrow(
      "not saved",
    );
    expect(calls.at(-1)).toMatchObject({ op: "write", previous: { hash: "external" } });
  } finally {
    localStorage.removeItem(key);
  }
});
