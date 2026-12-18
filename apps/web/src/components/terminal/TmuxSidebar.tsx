import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { isSameOrInsideProjectPath } from "@t3tools/shared/path";
import { useLocation } from "@tanstack/react-router";
import { AuthTerminalOperateScope, type EnvironmentId, type TmuxSession } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { SquareTerminalIcon, Trash2Icon } from "lucide-react";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "../../lib/utils";
import { useEnvironmentQueryData, useEnvironmentQueryRefresh } from "../../state/query";
import { useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { ProjectLabel } from "../ProjectLabel";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { WorkspaceAction } from "./TerminalWorkspaceControls";
import { useTerminalWorkspace } from "./useTerminalWorkspace";

type TmuxRow = TmuxSession & {
  project: EnvironmentProject | null;
  fallbackProjects: readonly EnvironmentProject[];
};

export function useTmuxSidebar(
  environmentId: EnvironmentId | null,
  projects: readonly EnvironmentProject[],
  projectIconFallbacksByKey: ReadonlyMap<string, readonly EnvironmentProject[]>,
  search: string,
): TmuxRow[] {
  const allowed = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const query =
    environmentId && allowed ? terminalEnvironment.listTmux({ environmentId, input: {} }) : null;
  const sessions = useEnvironmentQueryData(query);
  const { refresh, isPending } = useEnvironmentQueryRefresh(query);
  useLiveRefresh(() => (isPending() ? false : refresh()), {
    enabled: query !== null,
    intervalMs: sessions?.length ? 10_000 : 30_000,
  });
  if (!sessions?.length) return [];
  // Prefer the nearest project root, even for a detached session or a nested repository.
  const roots = projects
    .filter(
      (project) =>
        project.environmentId === environmentId && !project.isScratch && project.workspaceRoot,
    )
    .sort((a, b) => b.workspaceRoot.length - a.workspaceRoot.length);
  const needle = search.trim().toLowerCase();
  return sessions.flatMap((session) => {
    const { cwd } = session;
    const project = cwd ? roots.find((p) => isSameOrInsideProjectPath(p.workspaceRoot, cwd)) : null;
    const label = `tmux ${session.name} ${project?.title ?? ""}`;
    if (!label.toLowerCase().includes(needle)) return [];
    const fallbackProjects =
      project && projectIconFallbacksByKey.get(`${environmentId}:${project.id}`);
    return [{ ...session, project: project ?? null, fallbackProjects: fallbackProjects ?? [] }];
  });
}

function scrollToOption(node: HTMLLIElement | null) {
  node?.scrollIntoView({ block: "nearest" });
}

export function TmuxCard({
  session,
  active,
  onOpen,
  onEnd,
  search,
}: {
  session: TmuxRow;
  active: boolean;
  onOpen: (name: string) => void;
  onEnd?: (session: TmuxSession) => void;
  search?: { id: string; highlight: () => void; scroll: boolean };
}) {
  const gt = useGT();
  const { name, attached } = session;
  return (
    <li
      role="presentation"
      className="group/tmux relative"
      ref={search?.scroll ? scrollToOption : undefined}
    >
      <button
        type="button"
        id={search?.id}
        role={search ? "option" : undefined}
        aria-selected={search ? active : undefined}
        aria-current={!search && active ? "page" : undefined}
        tabIndex={search ? -1 : undefined}
        onMouseMove={search?.highlight}
        onPointerDown={search ? (event) => event.preventDefault() : undefined}
        onClick={() => onOpen(name)}
        className={cn(
          "flex w-full cursor-pointer flex-col gap-1 rounded-md px-2.5 py-1.5 text-left text-sm text-sidebar-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          active
            ? "bg-sidebar-row-active light:ring-1 light:ring-inset light:ring-sidebar-border/70"
            : "hover:bg-sidebar-row-hover",
        )}
      >
        <span className="flex w-full items-center gap-1.5 text-xs text-sidebar-muted-foreground">
          <ProjectLabel
            sourceIcon={
              <SquareTerminalIcon
                aria-hidden
                className={
                  session.project ? "size-3.5 shrink-0 text-icon-muted" : "size-4 shrink-0"
                }
              />
            }
            project={session.project}
            fallbackProjects={session.fallbackProjects}
          >
            <span className="min-w-0 truncate">
              {session.project?.title ? (
                <>
                  <span className="sr-only">tmux </span>
                  {session.project.title}
                </>
              ) : (
                "tmux"
              )}
            </span>
          </ProjectLabel>
          <span className="ml-auto shrink-0 text-2xs">
            {attached ? gt`Attached` : gt`Detached`}
          </span>
        </span>
        <span
          className={cn(
            "w-full truncate",
            onEnd && session.identity && "pr-6",
            active && "font-medium",
          )}
        >
          {name}
        </span>
      </button>
      {onEnd && session.identity && (
        <div className="absolute right-1.5 bottom-1 opacity-0 group-hover/tmux:opacity-100 group-focus-within/tmux:opacity-100 pointer-coarse:opacity-100">
          <SharedTooltipTrigger
            label={gt`End tmux session`}
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`End tmux session`}
                onClick={() => onEnd(session)}
              >
                <Trash2Icon />
              </Button>
            }
          />
        </div>
      )}
    </li>
  );
}

export function TmuxSidebar({
  environmentId,
  sessions,
  onOpen,
  onWorkspace,
}: {
  environmentId: EnvironmentId;
  sessions: readonly TmuxRow[];
  onOpen: (name: string) => void;
  onWorkspace: () => void;
}) {
  const gt = useGT();
  const allowed = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const workspace = useTerminalWorkspace(environmentId, sessions);
  const onTerminal = useLocation({ select: (location) => location.pathname === "/terminal" });
  const [expanded, setExpanded] = useLocalStorage("sidebar.tmux.expanded", true, Schema.Boolean);
  if (!allowed) return null;
  const assigned = new Set(workspace.groups.flatMap((g) => g.tabs.map((tab) => tab.tmux)));
  const available = sessions.filter((s) => !assigned.has(s.name));
  return (
    <section aria-label="tmux" data-thread-selection-safe className="mb-1">
      <div className="flex items-center pr-1">
        <CollapsibleSectionHeader expanded={expanded} onClick={() => setExpanded(!expanded)}>
          tmux
        </CollapsibleSectionHeader>
        <WorkspaceAction
          workspace={workspace}
          onOpen={() => {
            setExpanded(true);
            onWorkspace();
          }}
        />
      </div>
      {expanded && (
        <ul className="flex flex-col gap-px">
          {workspace.groups.map((g) => {
            const active = onTerminal && g.id === workspace.group.id;
            const name = g.name || gt`Terminal workspace`;
            const labels = g.tabs.map((tab) => tab.tmux ?? tab.label).join(" · ");
            return (
              <li key={g.id} className="group/workspace relative">
                <button
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    workspace.switchGroup(g.id);
                    onWorkspace();
                  }}
                  className={cn(
                    "flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    active
                      ? "bg-sidebar-row-active light:ring-1 light:ring-inset light:ring-sidebar-border/70"
                      : "hover:bg-sidebar-row-hover",
                  )}
                >
                  <SquareTerminalIcon className="size-4 shrink-0 text-icon-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{name}</span>
                    <span className="mt-0.5 block truncate text-xs text-sidebar-muted-foreground">
                      {labels || gt`New terminal`}
                    </span>
                  </span>
                  <span className="text-xs text-sidebar-muted-foreground tabular-nums group-hover/workspace:invisible group-focus-within/workspace:invisible pointer-coarse:invisible">
                    {g.tabs.length}
                  </span>
                </button>
                <div className="absolute top-1/2 right-1 -translate-y-1/2 opacity-0 group-hover/workspace:opacity-100 group-focus-within/workspace:opacity-100 pointer-coarse:opacity-100">
                  <WorkspaceAction workspace={workspace} target={g} />
                </div>
              </li>
            );
          })}
          {workspace.groups.length > 0 && available.length > 0 && (
            <li className="px-2.5 pt-2 pb-1 text-xs text-sidebar-muted-foreground">{gt`Available sessions`}</li>
          )}
          {available.map((session) => (
            <TmuxCard
              key={session.identity ?? session.name}
              onEnd={workspace.endTmux}
              session={session}
              onOpen={onOpen}
              active={false}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
