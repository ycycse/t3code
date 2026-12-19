// oxlint-disable effecttsgo/node-builtin-import -- Local Markdown uses O_NOFOLLOW and exclusive hard-link creation to protect existing files.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { NoteFileRequest, NoteFileResult } from "@t3tools/contracts";

const limit = 16 * 1024 * 1024;
const digest = (text: string) => NodeCrypto.createHash("sha256").update(text).digest("hex");
const missing = (e: unknown) => e instanceof Error && "code" in e && e.code === "ENOENT";

async function resolveFile(root: string, relative: string, create = false) {
  const segments = relative.split("/");
  const name = segments.pop()!;
  if (
    !/^.+--[0-9a-f-]{36}\.md$/u.test(name) ||
    segments.length > 16 ||
    [...segments, name].some(
      (part) => !part || part.startsWith(".") || /[:\\\x00-\x1f]/u.test(part),
    )
  )
    throw new Error("Invalid note path");
  let dir = root;
  for (const segment of ["notes", ...segments]) {
    dir = NodePath.join(dir, segment);
    if (create)
      await NodeFS.promises.mkdir(dir, { mode: 0o700 }).catch((error: unknown) => {
        if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
      });
    if (!(await NodeFS.promises.lstat(dir)).isDirectory()) throw new Error("Invalid note folder");
  }
  return NodePath.join(dir, name);
}

async function read(file: string) {
  const stat = await NodeFS.promises.lstat(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw new Error("Invalid note");
  const handle = await NodeFS.promises.open(
    file,
    NodeFS.constants.O_RDONLY | NodeFS.constants.O_NOFOLLOW,
  );
  try {
    const text = await handle.readFile("utf8");
    return { type: "file" as const, text, hash: digest(text) };
  } finally {
    await handle.close();
  }
}

// APFS commonly resolves case-only title changes to the same file.
async function aliases(old: string, target: string) {
  try {
    const current = await NodeFS.promises.lstat(old);
    const next = await NodeFS.promises.lstat(target);
    return current.dev === next.dev && current.ino === next.ino && next.nlink === 1;
  } catch (error) {
    if (missing(error)) return false;
    throw error;
  }
}

// All windows share one writer. Never blindly replace a file edited outside the app.
export function createNoteFiles(root: string) {
  async function run(
    input: typeof NoteFileRequest.Type,
    reveal: (file: string) => void,
  ): Promise<typeof NoteFileResult.Type> {
    const target = await resolveFile(root, input.path, input.op === "write");
    if (input.op === "read") return read(target);
    if (input.op === "reveal") {
      await read(target);
      reveal(target);
      return { type: "ok" };
    }
    const prev = input.op === "remove" ? input : input.previous;
    if (prev && prev.path.slice(-41) !== input.path.slice(-41)) return { type: "error" };
    const old = prev ? await resolveFile(root, prev.path) : undefined;
    if (prev && old && (await read(old)).hash !== prev.hash) return { type: "conflict" };
    if (input.op === "remove") {
      await NodeFS.promises.unlink(target);
      return { type: "ok" };
    }
    if (Buffer.byteLength(input.text) > limit) return { type: "error" };
    const hash = digest(input.text);
    if (old === target && hash === prev?.hash) return { type: "file", hash };
    const temp = NodePath.join(NodePath.dirname(target), "." + NodeCrypto.randomUUID() + ".tmp");
    await NodeFS.promises.writeFile(temp, input.text, { flag: "wx", mode: 0o600 });
    try {
      const sameFile = old && (old === target || (await aliases(old, target)));
      if (sameFile) await NodeFS.promises.rename(temp, target);
      else {
        // Exclusive installation for new names also protects unrelated files on moves.
        await NodeFS.promises.link(temp, target);
        if (old) await NodeFS.promises.unlink(old);
      }
    } finally {
      await NodeFS.promises.unlink(temp).catch((error: unknown) => {
        if (!missing(error)) throw error;
      });
    }
    return { type: "file", hash };
  }
  let queue = Promise.resolve();
  return (input: typeof NoteFileRequest.Type, reveal: (file: string) => void) => {
    const result = queue.then(() => run(input, reveal)).catch(() => ({ type: "error" as const }));
    queue = result.then(() => {});
    return result;
  };
}
