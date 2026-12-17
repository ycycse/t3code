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
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { useTerminalWorkspace } from "./useTerminalWorkspace";

export function useTmuxSidebar(environmentId: EnvironmentId | null, search: string) {
  const allowed = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const query =
    environmentId && allowed ? terminalEnvironment.listTmux({ environmentId, input: {} }) : null;
  const sessions = useEnvironmentQueryData(query);
  const { refresh, isPending } = useEnvironmentQueryRefresh(query);
  useLiveRefresh(() => (isPending() ? false : refresh()), {
    enabled: query !== null,
    intervalMs: sessions?.length ? 10_000 : 30_000,
  });
  const needle = search.trim().toLowerCase();
  return sessions?.filter(({ name }) => ("tmux " + name).toLowerCase().includes(needle)) ?? [];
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
  session: TmuxSession;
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
          <SquareTerminalIcon aria-hidden className="size-3.5" />
          tmux
          <span className="ml-auto text-2xs">{attached ? gt`Attached` : gt`Detached`}</span>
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
}: {
  environmentId: EnvironmentId;
  sessions: readonly TmuxSession[];
  onOpen: (name: string) => void;
}) {
  const { current, endTmux } = useTerminalWorkspace(environmentId);
  const onTerminal = useLocation({ select: (location) => location.pathname === "/terminal" });
  const [expanded, setExpanded] = useLocalStorage("sidebar.tmux.expanded", true, Schema.Boolean);
  return (
    <section aria-label="tmux" data-thread-selection-safe className="mb-1">
      <CollapsibleSectionHeader
        expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        accessory={<span className="text-2xs tabular-nums">{sessions.length}</span>}
      >
        tmux
      </CollapsibleSectionHeader>
      {expanded && (
        <ul className="flex flex-col gap-px">
          {sessions.map((session) => (
            <TmuxCard
              key={session.identity ?? session.name}
              onEnd={endTmux}
              session={session}
              onOpen={onOpen}
              active={
                onTerminal &&
                !!current &&
                (session.workspaceTerminalIds?.includes(current.id) ??
                  current.tmux === session.name)
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
}
