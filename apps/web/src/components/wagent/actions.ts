import { AsyncResult } from "effect/reactivity";
import type { ContextMenuSource, EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { topOfPinnedRunOrderKey, type useThreadActions } from "../../hooks/useThreadActions";
import { organizeWagent, useWagent } from "./store";
import type { WagentAction } from "./organization";

export function isWagentEnvironment(id: EnvironmentId) {
  return id === useWagent.getState().catalog?.environmentId;
}

// The same handlers serve menu, sweep, shortcut and drag operations. A callback from an old
// login must never fall through to the local server, even after the user switches accounts.
export function sidebarActions(
  local: ReturnType<typeof useThreadActions>,
  remote: EnvironmentId | undefined,
) {
  const apply = (ref: ScopedThreadRef, action: WagentAction) => {
    organizeWagent(ref, action);
    return Promise.resolve(AsyncResult.success(undefined));
  };
  const forRemote = (ref: ScopedThreadRef) => ref.environmentId === remote;
  const unpin = (ref: ScopedThreadRef) => apply(ref, { type: "unpin" });
  return {
    ...local,
    pinThread: (ref: ScopedThreadRef, opts?: { orderKey?: string }) =>
      forRemote(ref)
        ? apply(ref, { type: "pin", orderKey: opts?.orderKey ?? topOfPinnedRunOrderKey() ?? null })
        : local.pinThread(ref, opts),
    unpinThread: (ref: ScopedThreadRef) => (forRemote(ref) ? unpin(ref) : local.unpinThread(ref)),
    confirmAndUnpinThread: (...args: Parameters<typeof local.confirmAndUnpinThread>) =>
      forRemote(args[0]) ? unpin(args[0]) : local.confirmAndUnpinThread(...args),
    reorderPinnedThread: (ref: ScopedThreadRef, orderKey: string) =>
      forRemote(ref)
        ? apply(ref, { type: "pin", orderKey })
        : local.reorderPinnedThread(ref, orderKey),
    reorderActiveThread: (ref: ScopedThreadRef, orderKey: string) =>
      forRemote(ref)
        ? apply(ref, { type: "reorderActive", orderKey })
        : local.reorderActiveThread(ref, orderKey),
    settleThread: (ref: ScopedThreadRef) =>
      forRemote(ref) ? apply(ref, { type: "settle" }) : local.settleThread(ref),
    unsettleThread: (ref: ScopedThreadRef) =>
      forRemote(ref) ? apply(ref, { type: "unsettle" }) : local.unsettleThread(ref),
    snoozeThread: (ref: ScopedThreadRef, until: string) =>
      forRemote(ref) ? apply(ref, { type: "snooze", until }) : local.snoozeThread(ref, until),
    unsnoozeThread: (ref: ScopedThreadRef) =>
      forRemote(ref) ? apply(ref, { type: "wake" }) : local.unsnoozeThread(ref),
    markThreadUnread: (ref: ScopedThreadRef) =>
      forRemote(ref) ? organizeWagent(ref, { type: "unread" }) : local.markThreadUnread(ref),
  };
}

// The header opens the same menu as the sidebar, including the user's configured shortcuts.
type MenuHandler = (
  ref: ScopedThreadRef,
  position: { x: number; y: number },
  source: ContextMenuSource,
  fromSearch: boolean,
  rename: () => void,
) => void;
let menuHandler: MenuHandler | undefined;
export function registerWagentMenu(handler: MenuHandler) {
  menuHandler = handler;
  return () => {
    if (menuHandler === handler) menuHandler = undefined;
  };
}

export function openWagentMenu(
  ref: ScopedThreadRef,
  position: { x: number; y: number },
  source: ContextMenuSource,
  rename: () => void,
) {
  menuHandler?.(ref, position, source, false, rename);
}

export function wagentMenuAction(action: string) {
  return (
    [
      "archive",
      "pin",
      "unpin",
      "settle",
      "unsettle",
      "snooze",
      "unsnooze",
      "rename",
      "mark-unread",
      "copy",
      "copy-thread-id",
      "copy-path",
    ].includes(action) || action.startsWith("snooze:")
  );
}
