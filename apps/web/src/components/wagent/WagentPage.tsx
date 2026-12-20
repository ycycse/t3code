import { Navigate, useNavigate } from "@tanstack/react-router";
import { useClientSettings, useClientSettingsHydrated } from "../../hooks/useSettings";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { openWagentMenu } from "./actions";
import {
  RunId,
  wagentBtwTarget,
  type WagentDetail,
  type WagentHistory,
  type WagentBtwTarget,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import {
  ArchiveIcon,
  BookOpenIcon,
  MessageSquareDashed,
  TriangleAlert,
  LogOut,
  RefreshCw,
  Plus,
  PanelsTopLeft,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { toastManager } from "../ui/toast";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { ChatHeader } from "../chat/ChatHeader";
import { StandaloneTimeline } from "../chat/ReadOnlyThreadTimeline";
import { Spinner } from "../ui/spinner";
import {
  Menu,
  MenuTrigger,
  MenuPopup,
  MenuItem,
  MenuSeparator,
  MenuGroup,
  MenuGroupLabel,
} from "../ui/menu";
import { WagentSessionDialog } from "./WagentSessionDialog";
import { projectTurns, type WagentRow } from "./adapter";
import { WagentIcon } from "./WagentIcon";
import { ProblemNotice } from "./ProblemNotice";
import { WagentDetailsButton, WagentThreadDetails } from "./WagentThreadDetails";
import { WagentFiles } from "./WagentFiles";
import { WagentProcess } from "./WagentProcess";
import { TemporaryChatDialog, TemporaryChatHeader } from "./WagentTemporaryChat";
import { WagentComposer } from "./WagentComposer";
import {
  call,
  matchesSelection,
  openWagentFiles,
  type TemporaryChat,
  organizeWagent,
  loginWagent,
  restoreWagent,
  disconnectWagent,
  refreshCatalog,
  useWagent,
  type Problem,
} from "./store";

const ignore = () => {};

function Login() {
  const gt = useGT();
  const [saved, saveAddress] = useLocalStorage("wagent.origin", "", Schema.String);
  const [origin, setOrigin] = useState(saved);
  const drafts = useWagent((s) => s.drafts);
  const restore = useWagent((s) => s.restore);
  const [busy, setBusy] = useState(false);
  const error = useWagent((s) => s.error);
  const connect = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const username = String(data.get("username"));
    setBusy(true);
    const login = await loginWagent({
      op: "login",
      origin: origin.trim(),
      username,
      password: String(data.get("password")),
      remember: data.has("remember"),
    });
    if (login) saveAddress(login.origin);
    if (login?.rememberFailed)
      toastManager.add({
        type: "warning",
        title: gt`Signed in, but this device could not save the session.`,
      });
    setBusy(false);
  };

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto scrollbar-gutter-both p-6">
      <form className="my-auto flex w-full max-w-sm flex-col gap-4" onSubmit={connect}>
        <WagentIcon className="size-8" />
        <div>
          <h1 className="text-xl font-semibold">
            <T>Connect to WAgent</T>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            <T>Use your Companion login to continue shared sessions.</T>
          </p>
        </div>
        <label className="grid gap-1.5 text-sm">
          <T>Server URL</T>
          <Input
            required
            type="url"
            name="origin"
            spellCheck={false}
            autoComplete="off"
            placeholder="https://wagent.example.com"
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
          />
        </label>
        {/^http:/i.test(origin.trim()) && (
          <p className="flex items-start gap-2 text-xs text-foreground" role="status">
            <TriangleAlert className="size-4 shrink-0 text-warning" />
            <T>HTTP sends your password and messages without encryption.</T>
          </p>
        )}
        <label className="grid gap-1.5 text-sm">
          <T>Username</T>
          <Input
            required
            name="username"
            autoComplete="username"
            defaultValue="wagent"
            spellCheck={false}
          />
        </label>
        <label className="grid gap-1.5 text-sm">
          <T>Password</T>
          <Input required name="password" type="password" autoComplete="off" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox name="remember" defaultChecked />
          <T>Stay signed in on this device</T>
        </label>
        {error && <ProblemNotice code={error} />}
        {restore === "retry" && (
          <Button
            type="button"
            disabled={busy}
            variant="outline"
            onClick={() => void restoreWagent(true)}
          >
            <T>Retry</T>
          </Button>
        )}
        {Array.from(drafts.values()).some((draft) => draft.text) && (
          <details className="text-sm">
            <summary className="cursor-pointer">
              <T>Copy your drafts before signing in again.</T>
            </summary>
            {Array.from(
              drafts,
              ([id, draft]) =>
                draft.text && (
                  <Textarea key={id} className="mt-2" readOnly aria-label={id} value={draft.text} />
                ),
            )}
          </details>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? gt`Connecting…` : gt`Connect`}
        </Button>
      </form>
    </div>
  );
}

function Transcript({
  detail,
  connection,
  onError,
  row,
  refresh,
  problem,
  onTemporary,
}: {
  row: WagentRow;
  refresh: () => void;
  problem: Problem | null;
  onTemporary: ((command: string) => void) | undefined;
  detail: WagentDetail;
  connection: string;
  onError: (problem: Problem) => void;
}) {
  const gt = useGT();
  const [older, setOlder] = useState<WagentHistory | null>(null);
  const [loading, setLoading] = useState(false);
  const timestampFormat = useClientSettings((s) => s.timestampFormat);
  const current =
    older && older.sourceRevision === detail.wagentHistory?.sourceRevision ? older : null;
  const cursor = current ? current.olderCursor : detail.wagentHistory?.olderCursor;
  const turns = new Map(
    [...(current?.turns ?? []), ...detail.turns].map((turn) => [turn.id, turn]),
  );
  const loadMore = async () => {
    if (!cursor || loading) return;
    setLoading(true);
    const result = await call({ op: "history", connection, sessionId: detail.id, cursor });
    setLoading(false);
    if (
      result.type === "history" &&
      result.history.sourceRevision === detail.wagentHistory?.sourceRevision &&
      result.history.olderCursor !== cursor
    ) {
      setOlder({ ...result.history, turns: [...result.history.turns, ...(current?.turns ?? [])] });
    } else onError(result.type === "error" ? result.code : "conflict");
  };

  const entries = projectTurns(
    Array.from(turns.values()),
    row.thread.updatedAt,
    {
      attachment: gt`Attachment`,
      steps: (count) => gt`${{ count }} steps`,
    },
    (group, preview) => ({
      kind: preview ? "label" : "panel",
      render: () => (
        <WagentProcess
          key={JSON.stringify([connection, detail.id, group.turnId, group.groupId, preview])}
          connection={connection}
          sessionId={detail.id}
          group={group}
          preview={preview}
        />
      ),
    }),
  );
  return (
    <StandaloneTimeline
      threadKey={connection + "-" + encodeURIComponent(detail.id)}
      timelineEntries={entries}
      isWorking={detail.interaction?.state === "running"}
      latestRun={null}
      runningRunId={
        detail.interaction?.activeTurnId ? RunId.make(detail.interaction.activeTurnId) : null
      }
      runs={[]}
      onImageExpand={ignore}
      timestampFormat={timestampFormat}
      historyControls={
        cursor
          ? {
              hasMoreHistory: true,
              loading,
              error: null,
              onLoadEarlier: () => void loadMore(),
            }
          : undefined
      }
    >
      {({ scrollToEnd }) => (
        <WagentComposer
          onTemporary={onTemporary}
          connection={connection}
          detail={detail}
          row={row}
          problem={problem}
          refresh={refresh}
          scrollToEnd={scrollToEnd}
        />
      )}
    </StandaloneTimeline>
  );
}

function Conversation({
  side,
  connection,
  row,
  onNew,
}: {
  side: TemporaryChat | null;
  connection: string;
  row: WagentRow;
  onNew: () => void;
}) {
  const id = side?.viewId ?? row.thread.id;
  const [dialog, setDialog] = useState<{ target: WagentBtwTarget; command?: string } | null>(null);
  const detailsOpen = useWagent((s) => s.detailsOpen);
  const filesOpen = useWagent((s) => s.filesFor === id);
  const [detail, setDetail] = useState<WagentDetail | null>(null);
  const [error, setError] = useState<Problem | null>(null);
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((n) => n + 1);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- re-read remote changes when returning from Companion
  useEffect(() => {
    const onFocus = () => setVersion((n) => n + 1);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribe to the selected remote session and ignore late responses after a switch
  useEffect(() => {
    let disposed = false;
    let initial = true;
    let timer: number | undefined;
    const read = async () => {
      if (disposed) return;
      const result = await call({ op: "detail", connection, sessionId: id });
      if (disposed) return;
      if (result.type !== "detail") {
        setError(result.type === "error" ? result.code : "invalid");
        timer = window.setTimeout(read, 10000);
        return;
      }
      if (!matchesSelection(useWagent.getState(), result.detail)) {
        setDetail(null);
        setError("conflict");
        return;
      }
      setDetail(result.detail);
      if (initial) setError(null);
      else setError((prev) => (prev === "conflict" ? prev : null));
      initial = false;
      const shared = result.detail.wagentShared;
      const event =
        shared?.available && shared.generation
          ? await call({
              op: "watch",
              connection,
              sessionId: id,
              generation: shared.generation,
              busy: result.detail.interaction?.state === "running",
            })
          : null;
      if (!disposed)
        timer = window.setTimeout(
          read,
          event?.type === "changed" || event?.type === "timeout" ? 350 : 5000,
        );
    };
    void read();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      void call({ op: "unwatch", connection });
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- manual refresh restarts the snapshot and event stream
  }, [connection, id, version]);

  const parent = !error && detail && wagentBtwTarget(connection, detail);
  return (
    <>
      {side ? (
        <TemporaryChatHeader side={side} title={row.thread.title} refresh={refresh} />
      ) : (
        <Header
          row={row}
          refresh={refresh}
          onNew={onNew}
          onTemporary={parent ? () => setDialog({ target: parent }) : undefined}
        />
      )}
      {dialog && (
        <TemporaryChatDialog
          target={dialog.target}
          command={dialog.command}
          onClose={() => setDialog(null)}
        />
      )}
      <div className="@container relative flex min-h-0 flex-1">
        <div className="@container/wagent-chat flex min-w-0 flex-1 flex-col">
          {detail ? (
            <Transcript
              onTemporary={parent ? (command) => setDialog({ target: parent, command }) : undefined}
              detail={detail}
              row={row}
              connection={connection}
              problem={error}
              refresh={refresh}
              onError={setError}
            />
          ) : (
            <div className="m-auto">{error ? <ProblemNotice code={error} /> : <Spinner />}</div>
          )}
        </div>
        {filesOpen && (
          <WagentFiles
            key={row.project.workspaceRoot}
            connection={connection}
            sessionId={id}
            root={row.project.workspaceRoot}
            close={() => useWagent.setState({ filesFor: null })}
          />
        )}
        {detailsOpen && detail && (
          <WagentThreadDetails row={row} detail={detail} stale={error !== null} />
        )}
      </div>
    </>
  );
}

function Header({
  onTemporary,
  row,
  refresh,
  onNew,
}: {
  row?: WagentRow;
  onTemporary?: (() => void) | undefined;
  refresh?: () => void;
  onNew: () => void;
}) {
  const gt = useGT();
  const connection = useWagent((s) => s.connection);
  const origin = useWagent((s) => s.origin);
  const alias = useWagent((s) => (row ? s.marks.get(row.thread.id)?.alias : undefined));
  const navigate = useNavigate();
  const [webError, setWebError] = useState<Problem | null>(null);
  const ref = row && scopeThreadRef(row.thread.environmentId, row.thread.id);
  return (
    <WorkspacePageHeader electron data-chat-header>
      {row && ref ? (
        <ChatHeader
          activeThreadEnvironmentId={row.thread.environmentId}
          activeThreadId={row.thread.id}
          activeThreadTitle={alias ?? row.thread.title}
          externalActions={{
            rename: (title) => organizeWagent(ref, { type: "rename", title }),
            open: (position, source, rename) => openWagentMenu(ref, position, source, rename),
          }}
          isServerThread={false}
          activeProject={row.project}
          parentThreadLink={null}
          onOpenThread={ignore}
          rightPanelOpen={false}
        />
      ) : (
        <span className="min-w-0 flex-1 text-sm font-medium">
          <T>WAgent</T>
        </span>
      )}
      {connection && (
        <div className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
          {webError && <ProblemNotice code={webError} />}
          {onTemporary && (
            <SharedTooltipTrigger
              label={gt`Temporary chat` + " · /btw"}
              render={
                <Button
                  size="icon-sm"
                  variant="ghost-muted"
                  onClick={onTemporary}
                  aria-label={gt`Temporary chat`}
                  className="relative"
                />
              }
            >
              <MessageSquareDashed />
              {row?.thread.wagentBtwAttention && (
                <span
                  className="absolute right-1 top-1 size-1.5 rounded-full bg-warning"
                  aria-label={gt`Needs attention`}
                />
              )}
            </SharedTooltipTrigger>
          )}
          {row && <WagentDetailsButton />}
          <Menu>
            <MenuTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="ghost-muted"
                  aria-label={gt`WAgent`}
                  title={gt`WAgent`}
                />
              }
            >
              <WagentIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuGroup>
                <MenuGroupLabel>
                  <span className="block max-w-64 truncate">{origin}</span>
                </MenuGroupLabel>
                {row && (
                  <MenuItem onClick={openWagentFiles}>
                    <BookOpenIcon />
                    <T>Open file reader</T>
                  </MenuItem>
                )}
                <MenuItem onClick={() => void navigate({ to: "/settings/archived" })}>
                  <ArchiveIcon />
                  <T>Archived threads</T>
                </MenuItem>
                <MenuItem onClick={onNew}>
                  <Plus />
                  <T>New WAgent session</T>
                </MenuItem>
                <MenuItem
                  onClick={async () => {
                    const result = await call({
                      op: "openWeb",
                      connection,
                      ...(row && { sessionId: row.thread.id }),
                    });
                    setWebError(result.type === "error" ? result.code : null);
                  }}
                >
                  <PanelsTopLeft />
                  <T>Open WAgent Web</T>
                </MenuItem>
                <MenuItem
                  onClick={() => {
                    refresh?.();
                    void refreshCatalog(connection);
                  }}
                >
                  <RefreshCw />
                  <T>Refresh</T>
                </MenuItem>
              </MenuGroup>
              <MenuSeparator />
              <MenuItem
                onClick={() => {
                  disconnectWagent(connection);
                }}
              >
                <LogOut />
                <T>Disconnect</T>
              </MenuItem>
            </MenuPopup>
          </Menu>
        </div>
      )}
    </WorkspacePageHeader>
  );
}

export function WagentPage() {
  const enabled = useClientSettings((s) => s.wagentEnabled);
  const hydrated = useClientSettingsHydrated();
  if (!hydrated) return null;
  return enabled ? <WagentWorkspace /> : <Navigate to="/" replace />;
}

function WagentWorkspace() {
  const restoring = useWagent((s) => s.restore === "pending" || s.restore === "initial");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Direct routes also work when the mobile or collapsed sidebar is unmounted.
  useEffect(() => {
    void restoreWagent();
  }, []);
  const connection = useWagent((s) => s.connection);
  const row = useWagent((s) => s.catalog?.rows.find(({ thread }) => thread.id === s.selected));
  const side = useWagent((s) => s.side);
  const error = useWagent((s) => s.error);
  const [creating, setCreating] = useState<string | null>(null);
  const onNew = () => setCreating(connection);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Companion can create or archive sessions in its own window
  useEffect(() => {
    if (!connection) return;
    const onFocus = () => void refreshCatalog(connection);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [connection]);
  const hasSessions = useWagent((s) => Boolean(s.catalog?.rows.length));
  const gt = useGT();
  return (
    <SidebarInset data-chat-canvas className="h-dvh min-w-0 overflow-hidden">
      {connection && row ? (
        <Conversation
          key={connection + (side?.viewId ?? row.thread.id)}
          side={side}
          connection={connection}
          row={row}
          onNew={onNew}
        />
      ) : (
        <>
          <Header onNew={onNew} />
          {!window.desktopBridge?.wagent ? (
            <p className="m-auto">
              <T>Open WAgent in the desktop app.</T>
            </p>
          ) : !connection && restoring ? (
            <div
              role="status"
              className="m-auto flex items-center gap-2 text-sm text-muted-foreground"
            >
              <Spinner />
              {gt`Connecting…`}
            </div>
          ) : !connection ? (
            <Login />
          ) : (
            <div className="m-auto flex flex-col items-center gap-3 px-4 text-sm text-muted-foreground">
              {error ? (
                <ProblemNotice code={error} />
              ) : hasSessions ? (
                <p>{gt`Choose a thread`}</p>
              ) : (
                <p>
                  <T>No active shared sessions.</T>
                </p>
              )}
              <Button variant="outline" onClick={onNew}>
                <Plus />
                <T>New WAgent session</T>
              </Button>
            </div>
          )}
        </>
      )}
      {connection && connection === creating && (
        <WagentSessionDialog
          connection={connection}
          source={row}
          onClose={() => setCreating(null)}
          onCreated={(selected) => {
            setCreating(null);
            useWagent.setState({ selected });
          }}
        />
      )}
    </SidebarInset>
  );
}
