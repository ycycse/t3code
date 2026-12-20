// oxlint-disable effecttsgo/node-builtin-import -- Verify the actual contents of a disposable profile without accessing the system keychain.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import { createWagentSessionStore } from "./session.ts";

it("only writes OS ciphertext and blocks stale logins after a failed deletion", async () => {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "wagent-session-"));
  const login = {
    origin: "https://example.test",
    username: "reader",
    cookie: "codex_hub_session=opaque",
  };
  const encrypted = Buffer.from("opaque OS output");
  let available = false;
  let basic = false;
  let decrypted = JSON.stringify(login);
  let warnings = 0;
  const store = createWagentSessionStore(
    () => dir,
    {
      isEncryptionAvailable: () => available,
      getSelectedStorageBackend: () => (basic ? "basic_text" : "gnome_libsecret"),
      encryptString: (text) => {
        expect(text).toBe(JSON.stringify(login));
        return encrypted;
      },
      decryptString: (bytes) => {
        expect(bytes).toEqual(encrypted);
        return decrypted;
      },
    },
    () => {
      warnings++;
    },
  );
  try {
    expect(store.save(login)).toBe(false);
    available = true;
    basic = true;
    expect(store.save(login)).toBe(false);
    expect(await NodeFSP.readdir(dir)).toEqual([]);

    basic = false;
    expect(store.save(login)).toBe(true);
    const files = await NodeFSP.readdir(dir);
    expect(files).toHaveLength(1);
    const file = NodePath.join(dir, files[0]!);
    expect(await NodeFSP.readFile(file)).toEqual(encrypted);
    expect(store.read()).toEqual(login);
    decrypted = "not a session";
    expect(store.read()).toBeUndefined();

    // Simulate an unlink failure independently of user permissions.
    await NodeFSP.rename(file, file + ".old");
    await NodeFSP.mkdir(file);
    store.clear();
    store.clear();
    expect(warnings).toBe(1);
    await NodeFSP.rmdir(file);
    await NodeFSP.rename(file + ".old", file);
    decrypted = JSON.stringify(login);
    expect(store.read()).toBeUndefined();
    store.clear();
    expect(await NodeFSP.readdir(dir)).toEqual([]);
  } finally {
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
});
