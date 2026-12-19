import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ContextMenuSource } from "@t3tools/contracts";
import { ChevronDownIcon, PlusIcon } from "lucide-react";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { memo, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { contextMenuSourceOf } from "../../contextMenuSource";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useUiStateStore } from "../../uiStateStore";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { ProjectLabel } from "../ProjectLabel";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const FOLDER_DOT_CLASS_NAME = {
  attention: "bg-warning",
  failed: "bg-error",
  unread: "bg-success",
  working: "bg-info",
} as const;

const FOLDER_DOT_LABEL = {
  attention: msg({ context: "project folder status, read after its name" })`, needs you`,
  failed: msg({ context: "project folder status, read after its name" })`, failed`,
  unread: msg({ context: "project folder status, read after its name" })`, done`,
  working: msg({ context: "project folder status, read after its name" })`, working`,
} as const;

/** The folder's sidebar tree row; its thread rows name it as their parent. */
export function sidebarFolderRowId(projectKey: string) {
  return `folder:${projectKey}`;
}

export const SidebarProjectFolderHeader = memo(function SidebarProjectFolderHeader(props: {
  group: SidebarProjectSnapshot;
  name: string;
  workspaceHint: string;
  parent?: string;
  sourceIcon?: ReactNode;
  collapsed: boolean;
  hiddenThreads: readonly EnvironmentThreadShell[];
  onToggle: (group: SidebarProjectSnapshot) => void;
  onNewThread?: (group: SidebarProjectSnapshot) => void;
  onContextMenu?: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { group, collapsed, hiddenThreads } = props;
  const rowId = sidebarFolderRowId(group.projectKey);
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const hasHiddenThreads = hiddenThreads.length > 0;
  const dot = hasHiddenThreads
    ? resolveSidebarFolderDot(
        hiddenThreads.map((thread) => ({
          ...thread,
          lastVisitedAt: resolveThreadLastVisitedAt(
            thread.lastVisitedAt,
            localLastVisitedAtById[
              scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))
            ],
          ),
        })),
      )
    : null;
  const hasCount = collapsed && hiddenThreads.length > 0;
  return (
    <li
      data-testid="sidebar-project-folder"
      className="group/project-folder relative mt-1.5 list-none first:mt-0"
    >
      <SharedTooltipTrigger
        label={group.displayName}
        side="right"
        render={
          <button
            type="button"
            data-sidebar-row={rowId}
            data-sidebar-parent={props.parent ? "dir:" + props.parent : undefined}
            data-project-folder={group.projectKey}
            aria-expanded={!collapsed}
            aria-label={
              group.displayName +
              (dot ? m(FOLDER_DOT_LABEL[dot]) : "") +
              (hasCount ? " · " + hiddenThreads.length : "")
            }
            onClick={() => props.onToggle(group)}
            onContextMenu={(event) => {
              event.preventDefault();
              props.onContextMenu?.(
                group,
                { x: event.clientX, y: event.clientY },
                contextMenuSourceOf(event),
              );
            }}
            className="flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-thread-move-over:bg-sidebar-row-hover data-thread-move-over:ring-1 data-thread-move-over:ring-inset data-thread-move-over:ring-primary/70"
          />
        }
      >
        <ChevronDownIcon
          aria-hidden
          className={cn(
            "size-3 shrink-0 text-sidebar-muted-foreground transition-transform",
            collapsed && "-rotate-90",
          )}
        />
        <ProjectLabel
          project={group}
          fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
          className="flex-1 gap-1.5"
        >
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
            <span
              className="truncate text-xs font-medium text-sidebar-foreground/80"
              dir={textDirection(props.name)}
            >
              {props.name}
            </span>
            {props.workspaceHint && (
              <span
                className="max-w-[40%] shrink-0 truncate text-2xs text-sidebar-muted-foreground"
                dir="auto"
              >
                {props.workspaceHint}
              </span>
            )}
          </span>
        </ProjectLabel>
        {dot ? (
          <span className={cn("size-1.5 shrink-0 rounded-full", FOLDER_DOT_CLASS_NAME[dot])} />
        ) : null}
        {hasCount && (
          <span className="text-2xs tabular-nums text-sidebar-muted-foreground">
            {hiddenThreads.length}
          </span>
        )}
        <span
          className={cn(
            "flex shrink-0 items-center justify-center",
            props.onNewThread &&
              "size-4 pointer-fine:group-hover/project-folder:invisible pointer-fine:group-has-[[data-sidebar-action-for]:focus]/project-folder:invisible pointer-coarse:me-6",
          )}
        >
          {props.sourceIcon}
        </span>
      </SharedTooltipTrigger>
      {props.onNewThread && (
        <span className="absolute inset-y-0 right-1.5 flex items-center opacity-0 focus-within:opacity-100 group-hover/project-folder:opacity-100 pointer-coarse:opacity-100">
          <SharedTooltipTrigger
            render={
              <Button
                data-sidebar-action-for={rowId}
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`New thread in ${{ project: group.displayName }}`}
                onClick={() => props.onNewThread?.(group)}
              />
            }
            label={
              <>
                <T>
                  New thread in <Var>{group.displayName}</Var>
                </T>
              </>
            }
          >
            <PlusIcon aria-hidden />
          </SharedTooltipTrigger>
        </span>
      )}
    </li>
  );
});
