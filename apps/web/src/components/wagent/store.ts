import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import type {
  ScopedThreadRef,
  WagentCreation,
  WagentBtwTarget,
  WagentChange,
  WagentDetail,
  WagentRequest,
  WagentImage,
  WagentResponse,
} from "@t3tools/contracts";
import {
  wagentIsCodex,
  wagentImageLimit,
  wagentCanSend,
  wagentActions,
  wagentBtwCommand,
} from "@t3tools/contracts";
import { create } from "zustand";
import { projectCatalog, type WagentThreads } from "./adapter";
import {
  readMarks,
  reconcileMarks,
  changeMark,
  organizedThread,
  type WagentAction,
  organizationKey,
  writeMarks,
  type MarksById,
} from "./organization";
import { randomUUID } from "~/lib/utils";

export type Problem = Extract<WagentResponse, { type: "error" }>["code"];
export type TemporaryChat = { parent: WagentBtwTarget; id: string; viewId: string };
type Draft = {
  text: string;
  images?: readonly WagentImage[] | undefined;
  requestId?: string;
  command?: string | undefined;
  status?: "sending" | "uncertain";
  error?: Problem;
};
type State = {
  restore: "initial" | "pending" | "retry" | "done";
  detailsOpen: boolean;
  filesFor: string | null;
  connection: string | null;
  origin: string;
  catalog: WagentThreads | null;
  organizationKey: string | null;
  marks: MarksById;
  selected: string | null;
  side: TemporaryChat | null;
  drafts: ReadonlyMap<string, Draft>;
  suspendedDrafts: { key: string; drafts: ReadonlyMap<string, Draft> } | null;
  pendingCreation: { requestId: string; sessionId?: string } | null;
  error: Problem | null;
};

const empty: State = {
  restore: "done",
  detailsOpen: false,
  filesFor: null,
  connection: null,
  origin: "",
  catalog: null,
  organizationKey: null,
  marks: new Map(),
  selected: null,
  side: null,
  drafts: new Map(),
  suspendedDrafts: null,
  pendingCreation: null,
  error: null,
};

export const useWagent = create<State>(() => ({ ...empty, restore: "initial" }));

let loginVersion = 0;

// The desktop has already closed its connection when the preference write succeeds.
// Keep drafts in memory for the same account. An interrupted send may have reached the server.
export function deactivateWagent(expired = false) {
  ++loginVersion;
  const { drafts, organizationKey, suspendedDrafts } = useWagent.getState();
  const saved = new Map(drafts);
  for (const [id, draft] of saved) {
    if (draft.status === "sending")
      saved.set(id, { ...draft, status: "uncertain", error: "uncertain" });
  }
  useWagent.setState({
    ...empty,
    ...(expired && { drafts: saved, error: "expired" as const }),
    suspendedDrafts: organizationKey ? { key: organizationKey, drafts: saved } : suspendedDrafts,
  });
}

// The sidebar and route can mount together, including during a renderer reload.
// Only Electron knows whether a session exists and which server to contact.
export async function restoreWagent(retry = false) {
  const { connection, restore } = useWagent.getState();
  if (connection || restore !== (retry ? "retry" : "initial") || !window.desktopBridge?.wagent)
    return;
  const attempt = ++loginVersion;
  useWagent.setState({ restore: "pending", error: null });
  const result = await call({ op: "restore" });
  if (attempt !== loginVersion) return;
  if (result.type === "connected" && result.username !== undefined) {
    await connectWagent(result, result.username);
    return;
  }
  const error = result.type === "error" ? result.code : null;
  useWagent.setState({ restore: error === "unavailable" ? "retry" : "done", error });
}

export function disconnectWagent(connection: string) {
  ++loginVersion;
  useWagent.setState(empty);
  void call({ op: "logout", connection });
}

export async function loginWagent(input: Extract<WagentRequest, { op: "login" }>) {
  const attempt = ++loginVersion;
  const result = await call(input);
  if (attempt !== loginVersion) return;
  if (result.type === "connected") {
    await connectWagent(result, input.username);
    if (attempt === loginVersion) return result;
  } else if (result.type === "error") useWagent.setState({ error: result.code });
}

export function toggleWagentDetails() {
  useWagent.setState((state) => ({ detailsOpen: !state.detailsOpen, filesFor: null }));
}

export function openWagentFiles() {
  const { selected, side } = useWagent.getState();
  if (selected) useWagent.setState({ filesFor: side?.viewId ?? selected, detailsOpen: false });
}

export async function connectWagent(
  result: Extract<WagentResponse, { type: "connected" }>,
  username: string,
) {
  const attempt = loginVersion;
  const { connection, origin } = result;
  const catalog = projectCatalog(connection, result.catalog, origin);
  const key = await organizationKey(origin, username);
  if (attempt !== loginVersion) return;
  const { suspendedDrafts } = useWagent.getState();
  const marks = reconcileMarks(key, readMarks(key), catalog);
  useWagent.setState({
    ...empty,
    connection,
    origin,
    catalog,
    organizationKey: key,
    drafts: suspendedDrafts?.key === key ? suspendedDrafts.drafts : empty.drafts,
    marks,
    selected:
      catalog.rows.find(
        ({ thread }) =>
          !marks.get(thread.id)?.settledAt &&
          !effectiveSnoozed(organizedThread(thread, marks.get(thread.id)), {
            now: new Date().toISOString(),
          }),
      )?.thread.id ?? null,
  });
}

export function readWagentThread(ref: ScopedThreadRef) {
  const { catalog, marks } = useWagent.getState();
  if (catalog?.environmentId !== ref.environmentId) return null;
  const row = catalog.rows.find(({ thread }) => thread.id === ref.threadId);
  return row ? organizedThread(row.thread, marks.get(ref.threadId)) : null;
}

export function organizeWagent(ref: ScopedThreadRef, action: WagentAction) {
  const state = useWagent.getState();
  if (state.catalog?.environmentId !== ref.environmentId) return;
  // Only the raw remote flags can tell whether a future catalog has changed.
  const thread = state.catalog.rows.find((row) => row.thread.id === ref.threadId)?.thread;
  if (!thread) return;
  const previous = state.marks.get(thread.id);
  const marks = new Map(state.marks);
  marks.set(thread.id, changeMark(thread, previous, action, new Date().toISOString()));
  writeMarks(state.organizationKey, marks);
  useWagent.setState({ marks });
}

export async function call(input: WagentRequest): Promise<WagentResponse> {
  try {
    const bridge = window.desktopBridge?.wagent;
    if (bridge) {
      const result = await bridge(input);
      if (
        result.type === "error" &&
        result.code === "expired" &&
        input.op !== "login" &&
        input.op !== "restore" &&
        useWagent.getState().connection === input.connection
      ) {
        deactivateWagent(true);
      }
      return result;
    }
  } catch {
    // The desktop could have delivered a write before its IPC connection was lost.
  }
  if (input.op === "create" || input.op === "creationStatus")
    return { type: "error", code: "createUnknown" };
  if (input.op === "control") return { type: "error", code: "controlUnknown" };
  return {
    type: "error",
    code:
      input.op === "send" || input.op === "btwStart" || input.op === "btwStop"
        ? "uncertain"
        : "unavailable",
  };
}

// A metadata write may have reached Companion even if the reply was lost.
// Confirm against a fresh catalog in either case. Never replay a patch against a newer revision.
const archiving = new Set<string>();
function archiveEntry(catalog: WagentThreads, id: string, archived: boolean) {
  return archived
    ? catalog.archived.find((row) => row.id === id)
    : catalog.rows.find((row) => row.thread.id === id)?.thread;
}

export async function setWagentArchived(
  ref: ScopedThreadRef,
  archived: boolean,
  nativeId: string | null | undefined,
) {
  const { catalog, connection } = useWagent.getState();
  const sessionId = ref.threadId;
  if (!connection || catalog?.environmentId !== ref.environmentId) return false;
  const entry = archiveEntry(catalog, sessionId, !archived);
  if (!entry || entry.nativeId !== nativeId) return false;
  const key = connection + ":" + sessionId;
  if (archiving.has(key)) return false;
  archiving.add(key);
  try {
    const result = await call({
      op: "archive",
      connection,
      sessionId,
      requestId: randomUUID(),
      archived,
      ...(entry.nativeId !== undefined && { nativeId: entry.nativeId }),
    });
    const read = latestCatalogRead + 1;
    await refreshCatalog(connection);
    if (read !== latestCatalogRead) await refreshCatalog(connection);
    const current = useWagent.getState();
    if (
      current.connection !== connection ||
      !current.catalog ||
      current.error ||
      (result.type !== "archiveUpdated" &&
        !(result.type === "error" && result.code === "unavailable"))
    )
      return false;
    const updated = archiveEntry(current.catalog, sessionId, archived);
    if (!updated || updated.nativeId !== nativeId) return false;
    if (!archived) organizeWagent(ref, { type: "restore" });
    return true;
  } finally {
    archiving.delete(key);
  }
}

let latestCatalogRead = 0;
export async function refreshCatalog(connection: string) {
  if (useWagent.getState().connection !== connection) return;
  const read = ++latestCatalogRead;
  const result = await call({ op: "catalog", connection });
  if (useWagent.getState().connection !== connection || read !== latestCatalogRead) return;
  if (result.type === "catalog") {
    const { selected, origin, organizationKey, marks } = useWagent.getState();
    const catalog = projectCatalog(connection, result.catalog, origin);
    const exists = catalog.rows.some(({ thread }) => thread.id === selected);
    useWagent.setState({
      catalog,
      marks: reconcileMarks(organizationKey, marks, catalog),
      error: null,
      selected: exists ? selected : null,
      ...(!exists && { side: null }),
    });
  } else if (result.type === "error") {
    useWagent.setState({ error: result.code });
  }
}

// A lost reply may already have started the agent. Until resolved, only read the
// original receipt or catalog, including after the dialog is closed and reopened.
export async function createOrCheckSession(connection: string, params?: WagentCreation) {
  const { pendingCreation } = useWagent.getState();
  if (useWagent.getState().connection !== connection) return null;
  const requestId = pendingCreation?.requestId ?? randomUUID();
  let sessionId = pendingCreation?.sessionId;
  if (!sessionId) {
    if (!pendingCreation && !params) return null;
    useWagent.setState({ pendingCreation: { requestId } });
    const result = await call(
      params && !pendingCreation
        ? { op: "create", connection, requestId, params }
        : { op: "creationStatus", connection, requestId },
    );
    if (useWagent.getState().pendingCreation?.requestId !== requestId) return null;
    if (result.type !== "created") {
      const code = result.type === "error" ? result.code : "createUnknown";
      if (code !== "createUnknown") useWagent.setState({ pendingCreation: null });
      return { error: code };
    }
    sessionId = result.sessionId;
    useWagent.setState({ pendingCreation: { requestId, sessionId } });
  }
  // Companion publishes its project list asynchronously after registering a session.
  for (const delay of [0, 400, 1000, 2000]) {
    if (delay) await new Promise((resolve) => window.setTimeout(resolve, delay));
    if (useWagent.getState().pendingCreation?.requestId !== requestId) return null;
    await refreshCatalog(connection);
    const state = useWagent.getState();
    if (state.pendingCreation?.requestId !== requestId) return null;
    if (state.catalog?.rows.some(({ thread }) => thread.id === sessionId)) {
      useWagent.setState({ pendingCreation: null });
      return { sessionId };
    }
    if (state.error) break;
  }
  return null;
}

export function setDraft(id: string, draft: Draft) {
  useWagent.setState((state) => ({ drafts: new Map(state.drafts).set(id, draft) }));
}

export function matchesSelection(state: State, detail: WagentDetail) {
  const { selected, side } = state;
  if (!side) return selected === detail.id && !detail.wagentBtw;
  return (
    selected === side.parent.sessionId &&
    side.parent.connection === state.connection &&
    detail.id === side.viewId &&
    detail.wagentBtw?.parentId === selected &&
    detail.wagentBtw.id === side.id &&
    detail.wagentShared?.generation === side.parent.generation
  );
}

export async function controlSession(
  connection: string,
  detail: WagentDetail,
  change: WagentChange,
): Promise<WagentResponse> {
  const state = useWagent.getState();
  if (
    state.connection !== connection ||
    !matchesSelection(state, detail) ||
    !detail.wagentNativeSessionId ||
    !detail.wagentShared?.generation
  )
    return { type: "error", code: "conflict" };
  return call({
    op: "control",
    connection,
    sessionId: detail.id,
    revision: detail.revision,
    nativeId: detail.wagentNativeSessionId,
    generation: detail.wagentShared.generation,
    turnId: detail.interaction?.activeTurnId ?? null,
    requestId: randomUUID(),
    change,
  });
}

export async function sendDraft(
  connection: string,
  detail: WagentDetail,
  action?: "queue" | "steer" | "supplement",
) {
  const state = useWagent.getState();
  const draft = state.drafts.get(detail.id);
  const turnId = detail.interaction?.activeTurnId;
  if (
    !draft ||
    (!draft.text.trim() && !draft.images?.length) ||
    (draft.images?.length && (!wagentImageLimit(detail) || (action && !wagentIsCodex(detail)))) ||
    draft.status ||
    state.connection !== connection ||
    !matchesSelection(state, detail) ||
    wagentBtwCommand.test(draft.text) ||
    !detail.wagentShared ||
    (action ? !turnId || !wagentActions(detail)[action] : !wagentCanSend(detail))
  )
    return;
  setDraft(detail.id, { text: draft.text, images: draft.images, status: "sending" });
  const result = await call({
    op: "send",
    connection,
    sessionId: detail.id,
    text: draft.text,
    ...(draft.images?.length && { attachments: draft.images }),
    clientMessageId: randomUUID(),
    nativeId: detail.wagentNativeSessionId ?? null,
    revision: detail.revision,
    generation: detail.wagentShared.generation,
    ...(action && turnId && { followUp: { action, turnId } }),
  });
  if (useWagent.getState().connection !== connection) return;
  if (result.type === "sent" || result.type === "queued") {
    const row = state.catalog?.rows.find(({ thread }) => thread.id === detail.id);
    if (row)
      organizeWagent(scopeThreadRef(row.thread.environmentId, row.thread.id), { type: "sent" });
    setDraft(detail.id, { text: "" });
    return result;
  } else {
    const error = result.type === "error" ? result.code : "uncertain";
    setDraft(detail.id, {
      text: draft.text,
      images: draft.images,
      error,
      ...(error === "uncertain" && { status: "uncertain" }),
    });
  }
}
