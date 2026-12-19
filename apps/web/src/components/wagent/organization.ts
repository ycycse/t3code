import * as Schema from "effect/Schema";
import { getLocalStorageItem, setLocalStorageItem } from "../../hooks/useLocalStorage";
import type { WagentRow, WagentThreads } from "./adapter";

// The v1 format only contained settlement marks. Keep reading those records on upgrade.
const optionalTime = Schema.optional(Schema.NullOr(Schema.String));
const Marks = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    updatedAt: Schema.String,
    unread: Schema.Boolean,
    running: Schema.Boolean,
    attention: Schema.Boolean,
    settledAt: optionalTime,
    unsettledAt: optionalTime,
    pinnedAt: optionalTime,
    pinOrderKey: optionalTime,
    activeOrderKey: optionalTime,
    activeOrderAt: optionalTime,
    snoozedAt: optionalTime,
    snoozedUntil: optionalTime,
    alias: Schema.optional(Schema.String),
    manualUnread: Schema.optional(Schema.Boolean),
    visitedAt: optionalTime,
  }),
);
export type Mark = (typeof Marks.Type)[number];
export type MarksById = ReadonlyMap<string, Mark>;

// Connection ids change on every login. Only user-assigned aliases are stored, never the remote history or credentials.
export async function organizationKey(origin: string, username: string) {
  try {
    const bytes = new TextEncoder().encode(origin + "\0" + username);
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return "wagent.settled.v1." + btoa(String.fromCharCode(...new Uint8Array(hash)));
  } catch {
    // Login still works when persistent marks are unavailable.
    return null;
  }
}

export function readMarks(key: string | null): MarksById {
  if (!key) return new Map();
  try {
    return new Map(getLocalStorageItem(key, Marks)?.map((mark) => [mark.id, mark]));
  } catch {
    return new Map();
  }
}

export function writeMarks(key: string | null, marks: MarksById) {
  if (!key) return;
  try {
    setLocalStorageItem(key, [...marks.values()], Marks);
  } catch {
    // A storage restriction should not block in-memory triage or a successful send.
  }
}

type RemoteThread = WagentRow["thread"];

function activity(thread: RemoteThread) {
  return {
    id: thread.id,
    updatedAt: thread.updatedAt,
    unread: thread.unread,
    running: thread.latestRun !== null,
    attention: thread.hasPendingUserInput,
  };
}

export type WagentAction =
  | { type: "pin"; orderKey: string | null }
  | { type: "reorderActive"; orderKey: string }
  | { type: "snooze"; until: string }
  | { type: "rename"; title: string }
  | { type: "settle" | "unsettle" | "unpin" | "wake" | "restore" | "read" | "unread" | "sent" };

export function changeMark(
  thread: RemoteThread,
  previous: Mark | undefined,
  action: WagentAction,
  now: string,
): Mark {
  const mark = { ...previous, ...activity(thread) };
  const awake = { snoozedAt: null, snoozedUntil: null };
  const resumed = mark.settledAt ? { settledAt: null, unsettledAt: now } : {};
  switch (action.type) {
    case "pin":
      return {
        ...mark,
        ...awake,
        ...resumed,
        pinnedAt: mark.pinnedAt ?? now,
        pinOrderKey: action.orderKey,
      };
    case "unpin":
      return { ...mark, pinnedAt: null, pinOrderKey: null };
    case "reorderActive":
      return { ...mark, activeOrderKey: action.orderKey, activeOrderAt: now };
    case "settle":
      return {
        ...mark,
        ...awake,
        settledAt: now,
        unsettledAt: null,
        pinnedAt: null,
        pinOrderKey: null,
        activeOrderKey: null,
        activeOrderAt: null,
      };
    case "unsettle":
      return { ...mark, ...resumed };
    case "snooze":
      return { ...mark, snoozedAt: now, snoozedUntil: action.until };
    case "restore":
      return { ...mark, ...awake, ...resumed };
    case "wake":
      return { ...mark, ...awake };
    case "rename":
      return { ...mark, alias: action.title };
    case "sent":
      return { ...mark, ...resumed, ...awake, manualUnread: false, visitedAt: now };
    case "read":
      return { ...mark, manualUnread: false, visitedAt: now };
    case "unread":
      return { ...mark, manualUnread: true };
  }
}

export function organizedThread(thread: RemoteThread, mark: Mark | undefined): RemoteThread {
  if (!mark) return thread;
  return {
    ...thread,
    title: mark.alias ?? thread.title,
    unread: mark.manualUnread ?? thread.unread,
    lastVisitedAt: mark.visitedAt ?? thread.lastVisitedAt ?? null,
    settledOverride: mark.settledAt ? "settled" : null,
    settledAt: mark.settledAt ?? null,
    unsettledAt: mark.unsettledAt ?? null,
    pinnedAt: mark.pinnedAt ?? null,
    pinOrderKey: mark.pinOrderKey ?? null,
    activeOrderKey: mark.activeOrderKey ?? null,
    activeOrderAt: mark.activeOrderAt ?? null,
    snoozedAt: mark.snoozedAt ?? null,
    snoozedUntil: mark.snoozedUntil ?? null,
  };
}

// Compare remote timestamps with other remote timestamps, never with the local clock.
export function reconcileMarks(
  key: string | null,
  marks: MarksById,
  catalog: WagentThreads,
): MarksById {
  if (!marks.size) return marks;
  let next: Map<string, Mark> | undefined;
  for (const { thread } of catalog.rows) {
    const mark = marks.get(thread.id);
    if (!mark) continue;
    if (
      thread.updatedAt > mark.updatedAt ||
      (thread.unread && !mark.unread) ||
      (thread.latestRun !== null && !mark.running) ||
      (thread.hasPendingUserInput && !mark.attention)
    ) {
      next ??= new Map(marks);
      const { manualUnread: _manual, ...rest } = mark;
      next.set(thread.id, { ...rest, ...activity(thread), settledAt: null, visitedAt: null });
    }
  }
  if (!next) return marks;
  writeMarks(key, next);
  return next;
}
