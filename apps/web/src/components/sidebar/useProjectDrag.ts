import { useGT } from "gt-react";
import { useRef, useState, type DragEvent } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import { toastManager } from "../ui/toast";
import {
  moveProjectRows,
  sameProjectLayout,
  projectPath,
  type ProjectDrop,
  type ProjectIndex,
  type ProjectLayout,
} from "./projectDirectories";

type Point = { x: number; y: number };
const projectType = "application/x-t3-sidebar-project";

export function useProjectDrag(input: {
  index: ProjectIndex;
  layout: ProjectLayout;
  save: (update: (current: ProjectLayout) => ProjectLayout) => void;
  expand: (key: string) => void;
  clearSelection: () => void;
}) {
  const gt = useGT();
  const marker = useRef<HTMLElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const nativeId = useRef("");
  const [dragging, setDragging] = useState(false);
  const clear = useStableCallback(() => {
    window.clearTimeout(timer.current);
    if (marker.current) delete marker.current.dataset.terminalOver;
    marker.current = null;
  });
  const move = useStableCallback(
    (ids: readonly string[], target: ProjectDrop, siblings: readonly string[]) => {
      const before = input.layout;
      const next = moveProjectRows(before, input.index, ids, target, siblings);
      if (next === before) return false;
      input.save(() => next);
      input.clearSelection();
      const undo = toastManager.add({
        id: "sidebar-project-move",
        type: "info",
        title: gt`Sidebar updated`,
        actionProps: {
          children: gt`Undo`,
          onClick: () => {
            input.save((current) => (sameProjectLayout(current, next) ? before : current));
            toastManager.close(undo);
          },
        },
      });
      return true;
    },
  );
  const moveInside = useStableCallback((ids: readonly string[], parent: string) => {
    if (
      move(ids, { parent, anchor: parent, side: "inside" }, input.layout.order[parent] ?? []) &&
      input.index.byId.get(parent)?.collapsed === undefined
    )
      input.expand(parent);
  });
  const resolve = useStableCallback((point: Point, ids: readonly string[], commit = false) => {
    const el = document.elementFromPoint(point.x, point.y);
    const list = el?.closest<HTMLElement>("[data-project-list]");
    if (!list || !el || !list.contains(el) || ids.length === 0) {
      clear();
      return false;
    }
    const row =
      el.closest<HTMLElement>("[data-placement]") ??
      (el === list ? list.querySelector<HTMLElement>("[data-drop-root]") : null);
    if (!row) {
      clear();
      return false;
    }
    const rect = row.getBoundingClientRect();
    const id = row.dataset.placement ?? "";
    const heading = input.index.byId.has(id);
    const inside = !id || (heading && point.y >= rect.top + 6 && point.y < rect.bottom - 6);
    const target: ProjectDrop = {
      parent: inside ? id : (row.dataset.parent ?? ""),
      anchor: id,
      side: inside ? "inside" : point.y < rect.top + rect.height / 2 ? "before" : "after",
    };
    if (
      ids.includes(id) ||
      (ids.some((key) => input.index.byId.has(key)) &&
        projectPath(input.index.projects, target.parent).some((p) => ids.includes(p.id)))
    ) {
      clear();
      return false;
    }
    if (!commit) {
      if (marker.current !== row || row.dataset.terminalOver !== target.side) {
        clear();
        marker.current = row;
        row.dataset.terminalOver = target.side;
        if (inside && row.querySelector('[aria-expanded="false"]')) {
          timer.current = window.setTimeout(() => input.expand(id), 550);
        }
      }
      return true;
    }
    clear();
    const siblings = Array.from(list.querySelectorAll<HTMLElement>("[data-placement]"))
      .filter((r) => r.dataset.parent === target.parent && !!r.dataset.placement)
      .map((r) => r.dataset.placement!);
    if (!move(ids, target, siblings)) return false;
    if (inside && input.index.byId.get(id)?.collapsed === undefined) input.expand(id);
    return true;
  });
  function finish() {
    clear();
    nativeId.current = "";
    setDragging(false);
  }
  const drag = (event: DragEvent<HTMLUListElement>) => {
    if (!nativeId.current) return;
    event.preventDefault();
    event.stopPropagation();
    const drop = event.type === "drop";
    const valid = resolve({ x: event.clientX, y: event.clientY }, [nativeId.current], drop);
    event.dataTransfer.dropEffect = valid ? "move" : "none";
    if (drop) finish();
  };
  return {
    resolve,
    moveInside,
    clear,
    dragging,
    events: {
      onDragStartCapture: (event: DragEvent<HTMLUListElement>) => {
        if (!(event.target instanceof Element)) return;
        const row = event.target.closest<HTMLElement>("[data-placement]");
        if (!row?.dataset.placement || !event.target.closest("[draggable=true]")) return;
        nativeId.current = row.dataset.placement;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(projectType, "move");
        setDragging(true);
      },
      onDragOverCapture: drag,
      onDropCapture: drag,
      onDragEndCapture: finish,
      onDragLeaveCapture: (event: DragEvent<HTMLUListElement>) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          clear();
      },
    },
  };
}
