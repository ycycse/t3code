import { DndContext, PointerSensor, useSensor, useSensors, closestCenter } from "@dnd-kit/core";
import { SortableContext, horizontalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { type ReactNode } from "react";
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  AuthTerminalOperateScope,
  TMUX_SESSION_NAME,
  type EnvironmentId,
  type ServerConfig,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { PlusIcon, SquareTerminalIcon, TerminalIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import { TYPOGRAPHY_ADVANCED_STORAGE_KEY } from "../../appearanceFonts";
import { cn } from "../../lib/utils";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useEnvironmentQueryData } from "../../state/query";
import type { TerminalContextSelection } from "../../lib/terminalContext";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { primaryServerConfigAtom, primaryServerKeybindingsAtom } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { TerminalViewport } from "../ThreadTerminalDrawer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../ui/select";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { TerminalQuoteDialog } from "./TerminalQuoteDialog";
import { WorkspaceAction } from "./TerminalWorkspaceControls";
import { useTerminalWorkspace, workspaceId, type WorkspaceTab } from "./useTerminalWorkspace";

export function TerminalWorkspace() {
  const environmentId = usePrimaryEnvironmentId();
  const config = useAtomValue(primaryServerConfigAtom);
  const canOpen = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  if (environmentId && config && canOpen)
    return <ActiveWorkspace key={environmentId} environmentId={environmentId} config={config} />;
  return (
    <SidebarInset className="h-dvh min-w-0 overflow-hidden">
      <WorkspacePageHeader electron={Boolean(window.desktopBridge)}>
        <T>Terminal workspace</T>
      </WorkspacePageHeader>
      <div className="m-auto text-sm text-muted-foreground">
        <T>Terminal unavailable</T>
      </div>
    </SidebarInset>
  );
}

function ActiveWorkspace({
  environmentId,
  config,
}: {
  environmentId: EnvironmentId;
  config: ServerConfig;
}) {
  const gt = useGT();
  const sessions =
    useEnvironmentQueryData(terminalEnvironment.listTmux({ environmentId, input: {} })) ?? [];
  const workspace = useTerminalWorkspace(environmentId, sessions);
  return (
    <SidebarInset className="h-dvh min-w-0 overflow-hidden">
      <WorkspacePageHeader electron={Boolean(window.desktopBridge)} data-chat-header>
        <div className="flex min-w-0 flex-1 items-center gap-3 text-sm font-medium">
          <span className="flex min-w-0 max-w-[42%] items-center gap-1.5 text-muted-foreground">
            <SquareTerminalIcon className="size-4 shrink-0" />
            <span className="truncate">{config.hostname}</span>
          </span>
          <span aria-hidden className="text-muted-foreground">
            /
          </span>
          {workspace.groups.length > 1 ? (
            <Select
              value={workspace.group.id}
              onValueChange={(id) => {
                if (id !== null) workspace.switchGroup(id);
              }}
            >
              <SelectTrigger
                size="compact"
                variant="ghost"
                aria-label={gt`Terminal workspace`}
                className="min-w-0"
              >
                <span className="truncate text-sm font-medium text-foreground">
                  {workspace.group.name || gt`Terminal workspace`}
                </span>
              </SelectTrigger>
              <SelectPopup>
                {workspace.groups.map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    {g.name || gt`Terminal workspace`}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          ) : (
            <span className="truncate text-sm font-medium">
              {workspace.group.name || <T>Terminal workspace</T>}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {workspace.groups.length > 0 && (
            <WorkspaceAction workspace={workspace} target={workspace.group} />
          )}
          <WorkspaceAction workspace={workspace} />
        </div>
      </WorkspacePageHeader>
      <WorkspaceTabs
        key={workspace.group.id}
        environmentId={environmentId}
        config={config}
        workspace={workspace}
      />
    </SidebarInset>
  );
}

function SortableTab({
  id,
  selected,
  children,
}: {
  id: string;
  selected: boolean;
  children: ReactNode;
}) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "flex shrink-0 items-center rounded-md pr-0.5",
        selected ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/50",
        isDragging && "relative z-10 bg-accent shadow-sm",
      )}
    >
      {children}
    </div>
  );
}

function WorkspaceTabs({
  environmentId,
  config,
  workspace,
}: {
  environmentId: EnvironmentId;
  config: ServerConfig;
  workspace: ReturnType<typeof useTerminalWorkspace>;
}) {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const [advancedTypography] = useLocalStorage(
    TYPOGRAPHY_ADVANCED_STORAGE_KEY,
    false,
    Schema.Boolean,
  );
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const { tabs, current, open, select, closeTab, endTmux, refreshTmux } = workspace;
  // Restoring a tab after a restart must never recreate a session ended elsewhere.
  const [launchId, setLaunchId] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [selection, setSelection] = useState<TerminalContextSelection | null>(null);
  const { sessions } = workspace;
  const session = sessions?.find((s) => current && s.workspaceTerminalIds?.includes(current.id));
  const threadRef = scopeThreadRef(environmentId, workspaceId);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {current && (
        <div className="flex items-center gap-1 px-3 pb-1">
          <div className="flex min-w-0 gap-1 overflow-x-auto py-0.5">
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={({ active, over }) => {
                if (over && active.id !== over.id)
                  workspace.reorderTab(String(active.id), String(over.id));
              }}
            >
              <SortableContext
                items={tabs.map((t) => t.id)}
                strategy={horizontalListSortingStrategy}
              >
                {tabs.map((tab) => {
                  const selected = tab.id === current.id;
                  const label = tab.tmux ? gt`Detach from tmux` : gt`Close terminal`;
                  return (
                    <SortableTab key={tab.id} id={tab.id} selected={selected}>
                      <button
                        type="button"
                        aria-label={tab.label}
                        aria-pressed={selected}
                        className="flex h-7 min-w-0 cursor-pointer items-center gap-1.5 rounded-md pr-1 pl-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        onClick={() => {
                          select(tab.id);
                          setAdding(false);
                        }}
                      >
                        {tab.tmux ? (
                          <SquareTerminalIcon aria-hidden className="size-3.5" />
                        ) : (
                          <TerminalIcon aria-hidden className="size-3.5" />
                        )}
                        <span className={cn("max-w-44 truncate", selected && "font-medium")}>
                          {tab.tmux ?? tab.label}
                        </span>
                      </button>
                      <SharedTooltipTrigger
                        label={label}
                        render={
                          <Button
                            variant="ghost-muted"
                            size="icon-xs"
                            aria-label={label}
                            onClick={() => void closeTab(tab)}
                          >
                            <XIcon />
                          </Button>
                        }
                      />
                    </SortableTab>
                  );
                })}
              </SortableContext>
            </DndContext>
          </div>
          <SharedTooltipTrigger
            label={gt`New terminal`}
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt`New terminal`}
                onClick={() => setAdding(!adding)}
              >
                <PlusIcon />
              </Button>
            }
          />
        </div>
      )}
      {(!current || adding) && (
        <LaunchTerminal
          tabs={workspace.groups.flatMap((g) => g.tabs)}
          sessions={sessions ?? []}
          cwd={config.cwd}
          open={(name) => {
            setLaunchId(open(name));
            setAdding(false);
          }}
          cancel={current ? () => setAdding(false) : null}
        />
      )}
      {current && (
        <>
          <div className="min-h-0 flex-1 bg-(--terminal-background) p-2">
            <TerminalViewport
              key={current.id}
              advancedTypography={advancedTypography}
              threadRef={threadRef}
              threadId={workspaceId}
              terminalId={current.id}
              terminalLabel={current.label}
              cwd={config.cwd}
              {...(current.tmux
                ? {
                    runtimeEnv: {
                      [current.attachOnly || current.id !== launchId
                        ? "T3CODE_TMUX_ATTACH"
                        : "T3CODE_TMUX_SESSION"]: current.tmux,
                    },
                  }
                : {})}
              onSessionReady={current.tmux ? refreshTmux : undefined}
              onSessionExited={() => void closeTab(current, "exit")}
              onAddTerminalContext={setSelection}
              autoFocus
              visible
              keybindings={keybindings}
            />
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-2 text-xs text-muted-foreground">
            <span className="min-w-0 truncate">
              <T>Select output, then right-click and choose Add to chat.</T>
            </span>
            {current.tmux && (
              <div className="flex shrink-0 items-center gap-3">
                <span className="hidden sm:inline">
                  <T>Detach</T> · <kbd>Ctrl B</kbd> <kbd>D</kbd>
                </span>
                {session?.identity && (
                  <Button size="sm" variant="ghost-muted" onClick={() => void endTmux(session)}>
                    <Trash2Icon />
                    <T>End tmux session</T>
                  </Button>
                )}
              </div>
            )}
          </div>
        </>
      )}
      {selection && (
        <TerminalQuoteDialog selection={selection} onClose={() => setSelection(null)} />
      )}
    </div>
  );
}

function LaunchTerminal({
  tabs,
  sessions,
  cwd,
  open,
  cancel,
}: {
  tabs: readonly WorkspaceTab[];
  sessions: readonly { name: string }[];
  cwd: string;
  open: (name: string | null) => void;
  cancel: (() => void) | null;
}) {
  const gt = useGT();
  const [value, setValue] = useState(() => {
    const names = new Set(tabs.map((tab) => tab.tmux));
    for (const session of sessions) names.add(session.name);
    let index = 1;
    while (names.has(`t3-${index}`)) index++;
    return `t3-${index}`;
  });
  const name = value.trim();
  const valid = TMUX_SESSION_NAME.test(name);
  return (
    <form
      className={
        cancel
          ? "space-y-2 border-b border-border/60 px-4 py-3"
          : "m-auto w-full max-w-lg space-y-4 p-6"
      }
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) open(name);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") cancel?.();
      }}
    >
      {!cancel && (
        <div className="space-y-1.5">
          <SquareTerminalIcon className="mb-4 size-7 text-muted-foreground" />
          <h1 className="text-lg font-medium">
            <T>New terminal</T>
          </h1>
          <p className="truncate font-mono text-xs text-muted-foreground">{cwd}</p>
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        <T>Enter a new or existing tmux session name. Sessions keep running when you detach.</T>
      </p>
      <Input
        aria-label={gt`tmux session name`}
        autoFocus
        value={value}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setValue(event.currentTarget.value)}
      />
      {!valid && (
        <p className="text-xs text-muted-foreground">
          <T>
            Use up to 64 letters, numbers, underscores or hyphens. Start with a letter, number or
            underscore.
          </T>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={!valid}>
          <T>Open tmux</T>
        </Button>
        <Button type="button" variant="outline" onClick={() => open(null)}>
          <T>New shell</T>
        </Button>
        {cancel && (
          <Button type="button" variant="ghost" onClick={cancel}>
            <T>Cancel</T>
          </Button>
        )}
      </div>
    </form>
  );
}
