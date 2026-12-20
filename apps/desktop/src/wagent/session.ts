// oxlint-disable effecttsgo/node-builtin-import -- The single encrypted record is replaced synchronously with the active login in Electron main.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type * as Electron from "electron";
import * as Schema from "effect/Schema";

const SavedSession = Schema.Struct({
  origin: Schema.String,
  username: Schema.String,
  cookie: Schema.mutableKey(
    Schema.String.check(Schema.isPattern(/^codex_hub_session=[A-Za-z0-9_-]+$/u)),
  ),
});
const decode = Schema.decodeUnknownSync(Schema.fromJsonString(SavedSession));

export type WagentSession = typeof SavedSession.Type;
export type WagentSessionStore = {
  read: () => WagentSession | undefined;
  save: (login: WagentSession) => boolean;
  clear: () => void;
};

type KeyStore = Pick<
  Electron.SafeStorage,
  "isEncryptionAvailable" | "getSelectedStorageBackend" | "encryptString" | "decryptString"
>;

export function createWagentSessionStore(
  profile: () => string,
  storage: KeyStore,
  warnOnClearFailure: () => void,
): WagentSessionStore {
  const sessionPath = () => NodePath.join(profile(), "wagent-session.bin");
  const canEncrypt = () =>
    storage.isEncryptionAvailable() && storage.getSelectedStorageBackend?.() !== "basic_text";
  let clearFailed = false;

  return {
    read() {
      if (clearFailed) return undefined;
      try {
        const bytes = NodeFS.readFileSync(sessionPath());
        return canEncrypt() ? decode(storage.decryptString(bytes)) : undefined;
      } catch {
        // A missing, damaged or inaccessible record must not block a fresh login.
        return undefined;
      }
    },
    save(login) {
      try {
        if (!canEncrypt()) return false;
        const bytes = storage.encryptString(JSON.stringify(login));
        NodeFS.writeFileSync(sessionPath(), bytes, { mode: 0o600, flag: "wx" });
        return true;
      } catch {
        // No plaintext fallback, including when the OS key store is locked.
        return false;
      }
    },
    clear() {
      try {
        NodeFS.rmSync(sessionPath(), { force: true });
        clearFailed = false;
      } catch {
        // Never restore a previous account after a failed deletion. Still let
        // the caller revoke the remote session, even on a read-only profile.
        if (!clearFailed) warnOnClearFailure();
        clearFailed = true;
      }
    },
  };
}
