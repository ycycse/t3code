import { arrayMove } from "@dnd-kit/sortable";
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
const Group = Schema.Struct({ id: Schema.String, name: Schema.String, ...Workspace.fields });
const WorkspaceStore = Schema.Union([
  Schema.Struct({ selected: Schema.String, groups: Schema.Array(Group) }),
  Workspace,
]);
export type TerminalGroup = typeof Group.Type;
type Store = { selected: string; groups: readonly TerminalGroup[] };
const blank: TerminalGroup = { id: "", name: "", tabs: [], active: null };
const empty: Store = { selected: "", groups: [] };

// Keep the existing PTY ids on upgrade. Only persist the new shape on a user action.
function migrate(data: typeof WorkspaceStore.Type): Store {
  if ("groups" in data) return data;
  return data.tabs.length ? { selected: "", groups: [{ ...blank, ...data }] } : empty;
}

function updateGroup(state: Store, id: string, edit: (g: TerminalGroup) => TerminalGroup): Store {
  const groups = state.groups.length ? state.groups : [blank];
  return { ...state, groups: groups.map((g) => (g.id === id ? edit(g) : g)) };
}

export type WorkspaceTab = (typeof Workspace.Type.tabs)[number];

export function currentWorkspaceTab(group: TerminalGroup) {
  return group.tabs.find((tab) => tab.id === group.active) ?? group.tabs.at(-1);
}

// An external rename or switch-client changes a tab's target without changing its PTY id.
function withLiveNames(state: Store, sessions: readonly TmuxSession[]): Store {
  const names = new Map(
    sessions.flatMap((s) => (s.workspaceTerminalIds ?? []).map((id) => [id, s.name] as const)),
  );
  if (!names.size) return state;
  return {
    ...state,
    groups: state.groups.map((g) => ({
      ...g,
      tabs: g.tabs.map((t) => {
        const name = names.get(t.id);
        return t.tmux && name && name !== t.tmux
          ? { ...t, tmux: name, label: "tmux · " + name, attachOnly: true }
          : t;
      }),
    })),
  };
}

export function workspaceKey(environmentId: EnvironmentId) {
  return "terminal.workspace." + environmentId;
}

// Detach may still be awaiting its close reply when the user reopens the same card.
export const closingWorkspaceTabs = new Set<string>();

export function openWorkspaceTmux(
  environmentId: EnvironmentId,
  name: string,
  mode: "attach" | "create-or-attach",
  sessions: readonly TmuxSession[] = [],
) {
  const key = workspaceKey(environmentId);
  const state = withLiveNames(migrate(readLocalStorageValue(key, empty, WorkspaceStore)), sessions);
  // A sidebar search or reattach always returns to the owning workspace.
  const owner = state.groups.find((g) => g.tabs.some((t) => t.tmux === name));
  const selected = owner?.id ?? state.selected;
  const found = owner?.tabs.find((t) => t.tmux === name);
  const id = found && !closingWorkspaceTabs.has(found.id) ? found.id : randomUUID();
  const tab = { id, tmux: name, attachOnly: mode === "attach", label: "tmux · " + name };
  const next = updateGroup({ ...state, selected }, selected, (g) => ({
    ...g,
    tabs: found ? g.tabs.map((item) => (item === found ? tab : item)) : [...g.tabs, tab],
    active: id,
  }));
  writeLocalStorageValue(key, next, empty, WorkspaceStore);
  focusTerminal(scopeThreadRef(environmentId, workspaceId), id);
  return id;
}

export function useTerminalWorkspace(
  environmentId: EnvironmentId,
  sessions: readonly TmuxSession[],
) {
  const gt = useGT();
  const [data, write] = useLocalStorage(workspaceKey(environmentId), empty, WorkspaceStore);
  const state = withLiveNames(migrate(data), sessions);
  const groups = state.groups;
  const group = groups.find((g) => g.id === state.selected) ?? blank;
  const { tabs } = group;
  const save = (edit: (g: TerminalGroup) => TerminalGroup) =>
    write((value) => updateGroup(migrate(value), group.id, edit));

  function switchGroup(id: string) {
    write((value) => {
      const next = migrate(value);
      return next.groups.some((g) => g.id === id) ? { ...next, selected: id } : next;
    });
  }

  function nameGroup(name: string, target?: TerminalGroup) {
    const id = target?.id ?? randomUUID();
    write((value) => {
      const next = migrate(value);
      if (target) return updateGroup(next, id, (g) => ({ ...g, name }));
      return { selected: id, groups: [...next.groups, { ...blank, id, name }] };
    });
  }

  function removeEmptyGroup(id: string) {
    write((value) => {
      const next = migrate(value);
      const remaining = next.groups.filter((g) => g.id !== id || g.tabs.length > 0);
      return {
        groups: remaining,
        selected: next.selected === id ? (remaining[0]?.id ?? "") : next.selected,
      };
    });
  }

  const current = currentWorkspaceTab(group);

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
    if (tmux) return openWorkspaceTmux(environmentId, tmux, "create-or-attach", sessions);
    save((state) => {
      const labels = new Set(state.tabs.map((tab) => tab.label));
      let index = 1;
      while (labels.has(gt`Shell ${{ index }}`)) index++;
      const tab = {
        id: randomUUID(),
        tmux: null,
        label: gt`Shell ${{ index }}`,
      };
      return { ...state, tabs: [...state.tabs, tab], active: tab.id };
    });
  }

  function remove(id: string) {
    save((state) => {
      const remaining = state.tabs.filter((tab) => tab.id !== id);
      return {
        ...state,
        tabs: remaining,
        active: state.active === id ? (remaining.at(-1)?.id ?? null) : state.active,
      };
    });
  }

  function select(id: string) {
    save((state) => ({ ...state, active: id }));
  }
  return {
    sessions,
    groups,
    group,
    reorderTab: (id: string, over: string) =>
      save((g) => {
        const from = g.tabs.findIndex((t) => t.id === id);
        const to = g.tabs.findIndex((t) => t.id === over);
        return from < 0 || to < 0 || from === to
          ? g
          : { ...g, tabs: arrayMove([...g.tabs], from, to) };
      }),
    switchGroup,
    nameGroup,
    removeEmptyGroup,
    tabs,
    current,
    open,
    select,
    closeTab,
    endTmux,
    refreshTmux,
  };
}
