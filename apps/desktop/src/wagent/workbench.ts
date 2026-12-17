import * as Electron from "electron";
import type { WagentWebLogin } from "./client.ts";

// Never load Companion content into a T3 renderer. Only this in-memory partition
// receives the login cookie, and it cannot send it to a different port or host.
function createWorkspace({ id, origin, cookie, stop }: WagentWebLogin) {
  const session = Electron.session.fromPartition("wagent-" + id, { cache: false });
  const windows = new Set<Electron.BrowserWindow>();
  const allowed = (url: string) => URL.canParse(url) && new URL(url).origin === origin;
  session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  session.setPermissionCheckHandler(() => false);
  session.webRequest.onBeforeRequest(({ url }, answer) =>
    answer({ cancel: !allowed(url) && !url.startsWith("data:") }),
  );
  stop.signal.addEventListener(
    "abort",
    () => {
      for (const win of windows) win.destroy();
      void session.clearStorageData();
    },
    { once: true },
  );
  return async (sessionId?: string) => {
    const url = new URL(origin);
    if (sessionId) url.searchParams.set("session", sessionId);
    await session.cookies.set({
      url: origin,
      name: "codex_hub_session",
      value: cookie.slice(cookie.indexOf("=") + 1),
      path: "/",
      httpOnly: true,
      secure: url.protocol === "https:",
      sameSite: "lax",
    });
    if (stop.signal.aborted) {
      await session.clearStorageData();
      return;
    }
    for (const win of windows) {
      const current = win.webContents.getURL();
      if (
        current &&
        allowed(current) &&
        new URL(current).searchParams.get("session") === (sessionId ?? null)
      ) {
        win.show();
        return;
      }
    }
    const win = new Electron.BrowserWindow({
      title: "WAgent",
      width: 1200,
      height: 840,
      show: false,
      webPreferences: {
        session,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webviewTag: false,
      },
    });
    windows.add(win);
    win.once("closed", () => windows.delete(win));
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (event, destination) => {
      if (!allowed(destination)) event.preventDefault();
    });
    win.webContents.on("will-redirect", (event, destination) => {
      if (!allowed(destination)) event.preventDefault();
    });
    try {
      await win.loadURL(url.href);
      if (!win.isDestroyed()) win.show();
    } catch (error) {
      if (!win.isDestroyed()) win.destroy();
      throw error;
    }
  };
}

const workspaces = new WeakMap<WagentWebLogin, ReturnType<typeof createWorkspace>>();
export function openWagentWeb(login: WagentWebLogin, sessionId?: string) {
  let open = workspaces.get(login);
  if (!open) {
    open = createWorkspace(login);
    workspaces.set(login, open);
  }
  return open(sessionId);
}
