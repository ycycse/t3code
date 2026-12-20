import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import {
  orderRows,
  type ProjectIndex,
  type ProjectLayout,
  type projectTree,
  type SidebarProject,
} from "./projectDirectories";

type Tree = ReturnType<typeof projectTree<EnvironmentThreadShell>>["folders"];
type Folder = Tree extends Map<string, infer F> ? F : never;
type Placement = { id: string; anchor: string; parent: string; before: boolean };

export function projectRows(input: {
  tree: Tree;
  layout: ProjectLayout;
  index: ProjectIndex;
  cards: ReadonlyMap<string, ReactNode>;
  legacy: readonly Placement[];
  host: string | null;
  scope: ReadonlySet<string> | null;
  sessionKey: (thread: EnvironmentThreadShell) => string;
  renderHeading: (project: SidebarProject, folder: Folder) => ReactNode;
  thread: (thread: EnvironmentThreadShell, parent: string) => ReactNode;
  renderMore: (id: string, folder: Folder) => ReactNode;
}) {
  const { tree, index, layout, sessionKey } = input;
  const terminals = new Map<
    string,
    { id: string; card: ReactNode; legacy: Placement | undefined }[]
  >();
  const prior = new Map(input.legacy.map((p) => [p.id, p]));
  for (const [cardId, card] of input.cards) {
    const id = "terminal:" + input.host + ":" + cardId;
    const legacy = prior.get(cardId);
    const parent = index.parentOf(id, legacy?.parent ?? "");
    if (input.scope && !input.scope.has(parent)) continue;
    const list = terminals.get(parent) ?? [];
    list.push({ id, card, legacy });
    terminals.set(parent, list);
  }
  const result: ReactNode[] = [];
  function visit(parent: string, depth: number) {
    const folder = tree.get(parent);
    if (!folder || folder.collapsed) return;
    type Row = { id: string; content: ReactNode; heading?: boolean };
    const rows: Row[] = [];
    for (const thread of folder.threads) {
      rows.push({ id: sessionKey(thread), content: input.thread(thread, parent) });
    }
    for (const project of folder.children) {
      const child = tree.get(project.id);
      if (child)
        rows.push({ id: project.id, content: input.renderHeading(project, child), heading: true });
    }
    const placed = terminals.get(parent) ?? [];
    for (const { id, card, legacy } of placed.toReversed()) {
      const at = rows.findIndex((row) => row.id === legacy?.anchor);
      rows.splice(at < 0 ? 0 : at + Number(!legacy?.before), 0, { id, content: card });
    }
    for (const row of orderRows(rows, layout.order[parent], (r) => r.id)) {
      result.push(
        <li
          key={row.id}
          data-placement={row.id}
          data-parent={parent}
          className={cn("list-none rounded-md", row.heading && "mt-2 first:mt-0")}
          style={{
            marginInlineStart: Math.min(row.heading ? depth : Math.max(0, depth - 1), 5) * 12,
          }}
        >
          <ul
            className={cn(
              !row.heading &&
                parent &&
                row.id.startsWith("terminal:") &&
                "ps-(--sidebar-project-indent)",
            )}
          >
            {row.content}
          </ul>
        </li>,
      );
      if (row.heading) visit(row.id, depth + 1);
    }
    if (folder.hiddenThreads.length || folder.canShowLess)
      result.push(input.renderMore(parent, folder));
  }
  visit("", 0);
  return result;
}
