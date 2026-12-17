import { useAtomRefresh } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type EnvironmentId,
  type TmuxSession,
  ThreadId,
  TMUX_TARGET_NAME,
  TERMINAL_WORKSPACE_ID,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";
import { requestConfirmDialog } from "../../confirmDialog";
import { confirmTerminalClose } from "../../lib/terminalCloseConfirm";
import { terminalEnvironment } from "../../state/terminal";
import { useAtomCommand } from "../../state/use-atom-command";
import { toastManager } from "../ui/toast";
import { focusTerminal } from "../../lib/terminalFocus";
import { randomUUID } from "../../lib/utils";

// PTY keys need a stable namespace, not an agent thread. No conversation is created.
export const workspaceId = ThreadId.make(TERMINAL_WORKSPACE_ID);
const Workspace = Schema.Struct({
  tabs: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      tmux: Schema.NullOr(Schema.String.check(Schema.isPattern(TMUX_TARGET_NAME))),
      attachOnly: Schema.optional(Schema.Boolean),
      label: Schema.String,
    }),
  ),
  active: Schema.NullOr(Schema.String),
});
const empty: typeof Workspace.Type = { tabs: [], active: null };
export type WorkspaceTab = (typeof Workspace.Type.tabs)[number];

export function workspaceKey(environmentId: EnvironmentId) {
  return "terminal.workspace." + environmentId;
}

// Detach may still be awaiting its close reply when the user reopens the same card.
export const closingWorkspaceTabs = new Set<string>();

export function openWorkspaceTmux(
  environmentId: EnvironmentId,
  name: string,
  mode: "attach" | "create-or-attach",
) {
  const key = workspaceKey(environmentId);
  const state = readLocalStorageValue(key, empty, Workspace);
  const found = state.tabs.find((tab) => tab.tmux === name);
  const id = found && !closingWorkspaceTabs.has(found.id) ? found.id : randomUUID();
  const tab = { id, tmux: name, attachOnly: mode === "attach", label: "tmux · " + name };
  const tabs = found
    ? state.tabs.map((item) => (item === found ? tab : item))
    : [...state.tabs, tab];
  writeLocalStorageValue(key, { tabs, active: id }, empty, Workspace);
  focusTerminal(scopeThreadRef(environmentId, workspaceId), id);
  return id;
}

export function useTerminalWorkspace(environmentId: EnvironmentId) {
  const gt = useGT();
  const [{ tabs, active }, save] = useLocalStorage(workspaceKey(environmentId), empty, Workspace);
  const current = tabs.find((tab) => tab.id === active) ?? tabs.at(-1);

  const refreshTmux = useAtomRefresh(terminalEnvironment.listTmux({ environmentId, input: {} }));
  const close = useAtomCommand(terminalEnvironment.close, "terminal close");
  const end = useAtomCommand(terminalEnvironment.endTmux, "end tmux session");

  async function closeTab(tab: WorkspaceTab, reason: "close" | "exit" | "ended" = "close") {
    if (reason === "close" && !tab.tmux && !(await confirmTerminalClose([tab.label], window)))
      return;
    // An ended session must not be restored even if cleaning up the exited PTY fails.
    if (reason === "ended") remove(tab.id);
    // A manual close can also notify the viewport of exit before the RPC returns.
    if (closingWorkspaceTabs.has(tab.id)) return;
    closingWorkspaceTabs.add(tab.id);
    const result = await close({
      environmentId,
      input: { threadId: workspaceId, terminalId: tab.id, deleteHistory: true },
    });
    closingWorkspaceTabs.delete(tab.id);
    if (result._tag === "Success" && reason !== "ended") {
      remove(tab.id);
      if (tab.tmux) refreshTmux();
    }
  }

  async function endTmux({ name, identity, workspaceTerminalIds }: TmuxSession) {
    if (!identity) return;
    const tab = tabs.find((t) => t.tmux && workspaceTerminalIds?.includes(t.id));
    const confirmed = await requestConfirmDialog(
      [
        gt`End tmux session "${{ name }}"?`,
        gt`This closes all windows in this session for everyone connected. Running jobs may stop and unsaved work may be lost.`,
      ].join("\n"),
      { variant: "destructive", initialFocus: "cancel" },
      window,
    );
    if (!confirmed) return;
    const result = await end({
      environmentId,
      input: { name, identity, ...(tab && { terminalId: tab.id }) },
    });
    refreshTmux();
    if (result._tag !== "Success" || !result.value) {
      toastManager.add({
        type: "error",
        title: gt`Could not end the tmux session. Check the updated session list.`,
      });
      return;
    }
    if (tab) await closeTab(tab, "ended");
  }

  function open(tmux: string | null) {
    if (tmux) return openWorkspaceTmux(environmentId, tmux, "create-or-attach");
    save((state) => {
      const labels = new Set(state.tabs.map((tab) => tab.label));
      let index = 1;
      while (labels.has(gt`Shell ${{ index }}`)) index++;
      const tab = {
        id: randomUUID(),
        tmux: null,
        label: gt`Shell ${{ index }}`,
      };
      return { tabs: [...state.tabs, tab], active: tab.id };
    });
  }

  function remove(id: string) {
    save((state) => {
      const remaining = state.tabs.filter((tab) => tab.id !== id);
      return {
        tabs: remaining,
        active: state.active === id ? (remaining.at(-1)?.id ?? null) : state.active,
      };
    });
  }

  function select(id: string) {
    save((state) => ({ ...state, active: id }));
  }
  return { tabs, current, open, select, closeTab, endTmux, refreshTmux };
}
