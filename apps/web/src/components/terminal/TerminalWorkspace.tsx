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
import { PlusIcon, SquareTerminalIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import { TYPOGRAPHY_ADVANCED_STORAGE_KEY } from "../../appearanceFonts";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useEnvironmentQueryData } from "../../state/query";
import type { TerminalContextSelection } from "../../lib/terminalContext";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { primaryServerConfigAtom, primaryServerKeybindingsAtom } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { TerminalViewport } from "../ThreadTerminalDrawer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SidebarInset, SidebarTrigger } from "../ui/sidebar";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { TerminalQuoteDialog } from "./TerminalQuoteDialog";
import { useTerminalWorkspace, workspaceId, type WorkspaceTab } from "./useTerminalWorkspace";

export function TerminalWorkspace() {
  const environmentId = usePrimaryEnvironmentId();
  const config = useAtomValue(primaryServerConfigAtom);
  const canOpen = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  return (
    <SidebarInset className="h-dvh min-w-0 overflow-hidden">
      <WorkspacePageHeader electron={Boolean(window.desktopBridge)}>
        <SidebarTrigger />
        <SquareTerminalIcon className="size-4 text-muted-foreground" />
        <span className="truncate text-sm font-medium">
          <T>Terminal workspace</T>
        </span>
        <span className="truncate text-xs text-muted-foreground">{config?.hostname}</span>
      </WorkspacePageHeader>
      {environmentId && config && canOpen ? (
        <WorkspaceTabs key={environmentId} environmentId={environmentId} config={config} />
      ) : (
        <div className="m-auto text-sm text-muted-foreground">
          <T>Terminal unavailable</T>
        </div>
      )}
    </SidebarInset>
  );
}

function WorkspaceTabs({
  environmentId,
  config,
}: {
  environmentId: EnvironmentId;
  config: ServerConfig;
}) {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const [advancedTypography] = useLocalStorage(
    TYPOGRAPHY_ADVANCED_STORAGE_KEY,
    false,
    Schema.Boolean,
  );
  const { tabs, current, open, select, closeTab, endTmux, refreshTmux } =
    useTerminalWorkspace(environmentId);
  // Restoring a tab after a restart must never recreate a session ended elsewhere.
  const [launchId, setLaunchId] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [selection, setSelection] = useState<TerminalContextSelection | null>(null);
  const sessions = useEnvironmentQueryData(
    current?.tmux ? terminalEnvironment.listTmux({ environmentId, input: {} }) : null,
  );
  const session = sessions?.find((s) => current && s.workspaceTerminalIds?.includes(current.id));
  const threadRef = scopeThreadRef(environmentId, workspaceId);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {current && (
        <div className="flex items-center gap-1 border-b border-border/60 px-3 py-1">
          <div className="flex min-w-0 gap-1 overflow-x-auto">
            {tabs.map((tab) => {
              const label = tab.tmux ? gt`Detach from tmux` : gt`Close terminal`;
              return (
                <div
                  key={tab.id}
                  className={`flex shrink-0 items-center rounded-md ${tab.id === current.id ? "bg-accent" : ""}`}
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-pressed={tab.id === current.id}
                    onClick={() => {
                      select(tab.id);
                      setAdding(false);
                    }}
                  >
                    <span className="max-w-44 truncate">{tab.label}</span>
                  </Button>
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
                </div>
              );
            })}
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
          tabs={tabs}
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
          <div className="flex items-center justify-between gap-4 border-t border-border/60 px-4 py-2 text-xs text-muted-foreground">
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
  cwd,
  open,
  cancel,
}: {
  tabs: readonly WorkspaceTab[];
  cwd: string;
  open: (name: string | null) => void;
  cancel: (() => void) | null;
}) {
  const gt = useGT();
  const [value, setValue] = useState(() => {
    const names = new Set(tabs.map((tab) => tab.tmux));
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
