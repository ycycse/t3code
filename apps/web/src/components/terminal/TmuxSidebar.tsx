import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { isSameOrInsideProjectPath } from "@t3tools/shared/path";
import { useLocation } from "@tanstack/react-router";
import type { EnvironmentId, TmuxSession } from "@t3tools/contracts";
import type { ReactNode } from "react";
import { useGT } from "gt-react";
import { Layers2Icon, SquareTerminalIcon, Trash2Icon } from "lucide-react";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { cn } from "../../lib/utils";
import { useEnvironmentQueryData, useEnvironmentQueryRefresh } from "../../state/query";
import { terminalEnvironment } from "../../state/terminal";
import { ProjectLabel } from "../ProjectLabel";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { terminalDragType } from "./terminalLayout";
import { WorkspaceAction } from "./TerminalWorkspaceControls";
import { currentWorkspaceTab, useTerminalWorkspace } from "./useTerminalWorkspace";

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
  const query = environmentId ? terminalEnvironment.listTmux({ environmentId, input: {} }) : null;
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

type SearchOption = { id: string; highlight: () => void; scroll: boolean };

function TerminalCard({
  cardId,
  session,
  label,
  title,
  status,
  action,
  active,
  onOpen,
  search,
  description,
}: {
  cardId?: string | undefined;
  session?: TmuxRow | undefined;
  label: string;
  title: string;
  status?: ReactNode;
  action?: ReactNode;
  active: boolean;
  onOpen: () => void;
  search?: SearchOption | undefined;
  description?: string;
}) {
  const project = session?.project ?? null;
  const button = (
    <button
      type="button"
      id={search?.id}
      draggable={!!cardId}
      onDragStart={(event) => {
        if (cardId) {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(terminalDragType, cardId);
        }
      }}
      role={search ? "option" : undefined}
      aria-selected={search ? active : undefined}
      aria-current={!search && active ? "page" : undefined}
      tabIndex={search ? -1 : undefined}
      onMouseMove={search?.highlight}
      onPointerDown={search ? (event) => event.preventDefault() : undefined}
      onClick={onOpen}
      className={cn(
        "flex w-full cursor-pointer flex-col gap-1 overflow-hidden rounded-md px-(--sidebar-row-content-inset) py-(--sidebar-content-inset) text-left text-sidebar-foreground outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        active
          ? "bg-sidebar-row-active light:ring-1 light:ring-inset light:ring-sidebar-border/70 forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2"
          : "hover:bg-sidebar-row-hover",
      )}
    >
      <span className="flex h-5 w-full items-center gap-1.5 text-xs text-secondary-label">
        <ProjectLabel
          sourceIcon={
            <SquareTerminalIcon
              aria-hidden
              className={cn("shrink-0 text-icon-muted", project ? "size-3.5" : "size-4")}
            />
          }
          project={project}
          fallbackProjects={session?.fallbackProjects ?? []}
        >
          <span className="min-w-0 truncate">
            {project && <span className="sr-only">tmux </span>}
            {project?.title || label}
          </span>
        </ProjectLabel>
        <span
          className={cn(
            "ml-auto flex min-w-5 shrink-0 items-center justify-end gap-1 tabular-nums",
            action &&
              "pointer-fine:group-hover/terminal:opacity-0 pointer-fine:group-has-[:focus-visible]/terminal:opacity-0 pointer-coarse:pr-6",
          )}
        >
          {status}
        </span>
      </span>
      <span
        className={cn(
          "h-5 w-full truncate text-start text-sm",
          active
            ? "font-medium"
            : "text-sidebar-foreground/75 group-hover/terminal:text-sidebar-foreground group-focus-visible/terminal:text-sidebar-foreground",
        )}
      >
        {title}
      </span>
    </button>
  );
  return (
    <li
      data-terminal-id={cardId}
      data-thread-selection-safe
      role="presentation"
      className="group/terminal relative list-none py-0.5"
      ref={search?.scroll ? scrollToOption : undefined}
    >
      {description ? (
        <SharedTooltipTrigger
          render={button}
          label={description}
          side="right"
          className="whitespace-pre-line"
        />
      ) : (
        button
      )}
      {action && (
        <div className="pointer-events-none absolute top-2 right-2 opacity-0 group-hover/terminal:pointer-events-auto group-hover/terminal:opacity-100 group-has-[:focus-visible]/terminal:pointer-events-auto group-has-[:focus-visible]/terminal:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100">
          {action}
        </div>
      )}
    </li>
  );
}

export function TmuxCard({
  cardId,
  session,
  active,
  onOpen,
  onEnd,
  search,
}: {
  cardId?: string;
  session: TmuxRow;
  active: boolean;
  onOpen: (name: string) => void;
  onEnd?: (session: TmuxSession) => void;
  search?: SearchOption;
}) {
  const gt = useGT();
  return (
    <TerminalCard
      cardId={cardId}
      session={session}
      label="tmux"
      title={session.name}
      status={session.attached ? gt`Attached` : gt`Detached`}
      active={active}
      onOpen={() => onOpen(session.name)}
      search={search}
      action={
        onEnd &&
        session.identity && (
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
        )
      }
    />
  );
}

export function NewTerminalWorkspace({
  environmentId,
  onOpen,
}: {
  environmentId: EnvironmentId;
  onOpen: () => void;
}) {
  const workspace = useTerminalWorkspace(environmentId, []);
  return <WorkspaceAction workspace={workspace} onCreateFromSidebar={onOpen} />;
}

type CardListProps = {
  sessions: readonly TmuxRow[];
  onOpen: (name: string) => void;
  onWorkspace: () => void;
  children: (cards: ReadonlyMap<string, ReactNode>) => ReactNode;
};

export function TmuxSidebar({
  environmentId,
  ...props
}: CardListProps & { environmentId: EnvironmentId | null }) {
  return environmentId ? (
    <TerminalRows {...props} environmentId={environmentId} />
  ) : (
    props.children(new Map())
  );
}

function TerminalRows({
  environmentId,
  sessions,
  onOpen,
  onWorkspace,
  children,
}: CardListProps & { environmentId: EnvironmentId }) {
  const gt = useGT();
  const workspace = useTerminalWorkspace(environmentId, sessions);
  const onTerminal = useLocation({ select: (location) => location.pathname === "/terminal" });
  const cards = new Map<string, ReactNode>();

  const byName = new Map(sessions.map((session) => [session.name, session]));
  const assigned = new Set(workspace.groups.flatMap((g) => g.tabs.map((tab) => tab.tmux)));
  for (const group of workspace.groups) {
    const id = "workspace:" + group.id;
    const current = currentWorkspaceTab(group);
    const title = group.name || gt`Terminal workspace`;
    const labels = group.tabs.map((tab) => tab.tmux ?? tab.label);
    const tabName = current?.tmux ?? current?.label;
    const repeat = current?.tmux?.toLowerCase() === title.toLowerCase();
    cards.set(
      id,
      <TerminalCard
        key={id}
        cardId={id}
        session={current?.tmux ? byName.get(current.tmux) : undefined}
        label={repeat ? "tmux" : (tabName ?? gt`New terminal`)}
        title={title}
        description={[title, ...labels].join("\n")}
        status={
          labels.length > 1 && (
            <>
              <Layers2Icon aria-hidden className="size-3.5" />
              {labels.length}
            </>
          )
        }
        active={onTerminal && group.id === workspace.group.id}
        onOpen={() => {
          workspace.switchGroup(group.id);
          onWorkspace();
        }}
        action={<WorkspaceAction workspace={workspace} target={group} />}
      />,
    );
  }
  for (const session of sessions) {
    if (assigned.has(session.name)) continue;
    const id = "tmux:" + (session.identity ?? session.name);
    cards.set(
      id,
      <TmuxCard
        key={id}
        cardId={id}
        onEnd={workspace.endTmux}
        session={session}
        onOpen={onOpen}
        active={false}
      />,
    );
  }
  return children(cards);
}
