// oxlint-disable effecttsgo/node-builtin-import -- Verify real links and file permissions on disk.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { it, expect } from "vite-plus/test";
import { createNoteFiles } from "./files.ts";

const name = "Notes--22110000-0000-4000-8000-000000000000.md";
const write = {
  op: "write" as const,
  path: "Work/" + name,
  text: "# Status\n\n- [ ] check",
  previous: null,
};
async function notebook() {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "note-test-"));
  const files = createNoteFiles(dir);
  return {
    dir,
    call: (input: Parameters<typeof files>[0]) => files(input, () => {}),
    [Symbol.asyncDispose]: () => NodeFSP.rm(dir, { recursive: true, force: true }),
  };
}

it("moves plain Markdown into nested folders and leaves external edits intact on stale write or delete", async () => {
  await using db = await notebook();
  const original = await db.call(write);
  if (original.type !== "file") throw new Error("Failed to create note");
  const path = "Archive/Work/" + name;
  const previous = { path: write.path, hash: original.hash };
  const copy = await db.call({ ...write, previous, path });
  expect(copy).toEqual(original);
  expect((await db.call({ op: "read", path: write.path })).type).toBe("error");
  const file = NodePath.join(db.dir, "notes", path);
  expect(await NodeFSP.readFile(file, "utf8")).toBe(write.text);
  await NodeFSP.writeFile(file, "external");
  expect(await db.call({ ...write, path, previous: { ...previous, path } })).toEqual({
    type: "conflict",
  });
  expect(await db.call({ op: "remove", path, hash: original.hash })).toEqual({ type: "conflict" });
  expect(await NodeFSP.readFile(file, "utf8")).toBe("external");
});
it("serializes competing saves and rejects traversal, symlink folders and linked files", async () => {
  await using db = await notebook();
  const initial = await db.call(write);
  if (initial.type !== "file") throw new Error("Failed to create note");
  const next = { ...write, previous: { path: write.path, hash: initial.hash } };
  const results = await Promise.all(["one", "two"].map((text) => db.call({ ...next, text })));
  expect(results.map((result) => result.type)).toEqual(["file", "conflict"]);
  const folder = NodePath.join(db.dir, "notes");
  await NodeFSP.symlink(db.dir, NodePath.join(folder, "link"), "dir");
  await NodeFSP.symlink(NodePath.join(folder, write.path), NodePath.join(folder, name));
  for (const path of [
    "../" + name,
    "/tmp/" + name,
    "link/" + name,
    ".private/" + name,
    "test.txt",
    name,
  ]) {
    expect((await db.call({ ...write, path })).type).toBe("error");
    expect((await db.call({ op: "read", path })).type).toBe("error");
  }
  expect(await NodeFSP.readFile(NodePath.join(folder, write.path), "utf8")).toBe("one");
});

it("preserves later edits when the title changes only in case", async () => {
  await using db = await notebook();
  const original = await db.call(write);
  if (original.type !== "file") throw new Error("Failed to create note");
  const path = write.path.replace("Notes", "notes");
  const renamed = await db.call({
    ...write,
    path,
    previous: { path: write.path, hash: original.hash },
  });
  expect(renamed).toEqual(original);
  const latest = await db.call({
    ...write,
    path,
    previous: { path, hash: original.hash },
    text: "edited",
  });
  expect(await db.call({ op: "read", path })).toEqual({ ...latest, text: "edited" });
});
