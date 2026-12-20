import * as Schema from "effect/Schema";
import { type DragEvent, type ReactNode, useRef } from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";

const placements = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    anchor: Schema.String,
    parent: Schema.String,
    before: Schema.Boolean,
  }),
);
type Placements = typeof placements.Type;
type Position = Placements[number];
type Target = {
  key: string;
  parent: string;
  heading?: boolean;
  project?: boolean;
  collapsed?: boolean;
  depth?: number;
  expand?: () => void;
};
const root = { anchor: "", parent: "", before: false };
export const terminalDragType = "application/x-t3-terminal-card";

// Consecutive terminals share an anchor, never a chain of references to
// one another. A missing conversation falls back to its group or the top.
function moveTerminal(
  list: Placements,
  id: string,
  target: Omit<Position, "id">,
  relative?: string,
  after = false,
) {
  if (relative === id) return list;
  const next = list.filter((entry) => entry.id !== id);
  const index = next.findIndex((entry) => entry.id === relative);
  const placement = { ...target, id };
  next.splice(index < 0 ? next.length : index + Number(after), 0, placement);
  return next;
}

export function useTerminalLayout(
  storageKey: string,
  targets: Map<string, Target>,
  hidden?: ReadonlySet<string>,
  resolveProjectKey?: (key: string) => string,
  combinedParents?: ReadonlyMap<string, string>,
) {
  const [list, save] = useLocalStorage(storageKey, [], placements);
  const marker = useRef<HTMLElement | null>(null);
  const byKey = new Map(Array.from(targets.values(), (target) => [target.key, target]));
  function folderKey(key: string) {
    if (!key.startsWith("folder:")) return key;
    const resolved = resolveProjectKey
      ? "folder:" + resolveProjectKey(key.slice("folder:".length))
      : key;
    return combinedParents?.get(resolved) ?? resolved;
  }
  function locate(saved: Position) {
    const entry = { ...saved, anchor: folderKey(saved.anchor), parent: folderKey(saved.parent) };
    const anchor = byKey.get(entry.anchor);
    if (
      anchor &&
      (anchor.parent === entry.parent || (anchor.heading && anchor.key === entry.parent))
    )
      return entry;
    if (entry.parent && (byKey.has(entry.parent) || hidden?.has(entry.parent)))
      return { anchor: entry.parent, parent: entry.parent, before: false };
    return root;
  }
  function arrange(cards: ReadonlyMap<string, ReactNode>) {
    const slots = new Map<string, ReactNode[]>();
    const placed = new Set<string>();
    function add(id: string, position: Omit<Position, "id">) {
      if (!cards.has(id) || placed.has(id)) return;
      placed.add(id);
      const parent = byKey.get(position.parent);
      if (parent?.collapsed || hidden?.has(position.parent)) return;
      const key = (position.before ? "before:" : "after:") + position.anchor;
      const slot = slots.get(key) ?? [];
      const card = cards.get(id);
      slot.push(
        parent ? (
          <li
            key={id}
            className="list-none"
            style={{
              marginInlineStart: parent.project
                ? "var(--sidebar-project-indent)"
                : Math.min((parent.depth ?? 0) + 1, 6) * 12,
            }}
          >
            <ul>{card}</ul>
          </li>
        ) : (
          card
        ),
      );
      slots.set(key, slot);
    }
    for (const entry of list) add(entry.id, locate(entry));
    for (const id of cards.keys()) add(id, root);
    return (row = "", before = false) =>
      slots.get((before ? "before:" : "after:") + (targets.get(row)?.key ?? row)) ?? [];
  }

  function clear() {
    if (marker.current) delete marker.current.dataset.terminalOver;
    marker.current = null;
  }
  function drag(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes(terminalDragType)) return;
    const el = event.target;
    if (!(el instanceof Element) || !event.currentTarget.contains(el)) return;
    const row = el.closest("li");
    const relative = row?.dataset.terminalId;
    const key =
      row?.dataset.threadItem ??
      row?.querySelector<HTMLElement>("[data-sidebar-row]")?.dataset.sidebarRow;
    const target = key ? targets.get(key) : undefined;
    clear();
    if (row && !relative && !target) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    const rect = row?.getBoundingClientRect();
    const before = !rect || event.clientY < rect.y + rect.height / 2;
    const inside = target?.heading && rect && event.clientY >= rect.y + 6;
    if (event.type === "dragover") {
      marker.current = row ?? event.currentTarget;
      marker.current.dataset.terminalOver = inside ? "inside" : before ? "before" : "after";
      return;
    }
    const id = event.dataTransfer.getData(terminalDragType);
    const ids = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>("[data-terminal-id]"),
      (item) => item.dataset.terminalId!,
    );
    if (!ids.includes(id)) return;
    if (inside && target.collapsed) target.expand?.();
    save((previous) => {
      const neighbor = previous.find((entry) => entry.id === relative);
      const position = target
        ? {
            anchor: target.key,
            parent: inside ? target.key : target.parent,
            before: inside ? false : before,
          }
        : neighbor
          ? locate(neighbor)
          : root;
      const known = new Set(previous.map((p) => p.id));
      const order = [
        ...previous,
        ...ids.filter((key) => !known.has(key)).map((key) => ({ ...root, id: key })),
      ];
      return moveTerminal(order, id, position, relative, !before);
    });
  }
  return {
    arrange,
    events: {
      onDragOverCapture: drag,
      onDropCapture: drag,
      onDragEndCapture: clear,
      onDragLeaveCapture: (e: DragEvent<HTMLElement>) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
          clear();
      },
    },
  };
}

export type TerminalTargets = Map<string, Target>;
