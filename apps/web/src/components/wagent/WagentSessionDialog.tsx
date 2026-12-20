import { useEnvironmentLookups, useSortedProjectGroups } from "../CommandPaletteLookups";
import { useProjectChoices, ProjectOptions } from "../sidebar/ProjectPicker";
import { assignSession } from "../sidebar/projectDirectories";
import { WagentHarness, type WagentCreation, type WagentSessionOptions } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { FolderOpen, MessagesSquare } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuTrigger } from "../ui/menu";
import { WagentLaunchPermissions } from "./WagentPermissions";
import { WagentPicker } from "./WagentPicker";
import { Spinner } from "../ui/spinner";
import { agentFor, type WagentRow } from "./adapter";
import { ProblemNotice } from "./ProblemNotice";
import { call, createOrCheckSession, useWagent, type Problem } from "./store";
import { WagentIcon } from "./WagentIcon";

const isHarness = Schema.is(WagentHarness);

export function WagentSessionDialog({
  connection,
  source,
  project,
  sidebarProject,
  onClose,
  onBrowse,
  onCreated,
}: {
  connection: string;
  source?: WagentRow | undefined;
  sidebarProject?: string;
  project?: { directory: string; workspaceId: string | undefined; workspaceName: string };
  onClose: () => void;
  onBrowse?: () => void;
  onCreated: (id: string) => void;
}) {
  const gt = useGT();
  const origin = useWagent((s) => s.origin);
  const catalog = useWagent((s) => s.catalog);
  const pending = useWagent((s) => s.pendingCreation);
  const { environmentLabelById } = useEnvironmentLookups();
  const groups = useSortedProjectGroups(environmentLabelById);
  const { index, save, sources } = useProjectChoices(groups);
  const owner = useWagent((s) => s.organizationKey);
  const [destination, setDestination] = useState(sidebarProject ?? "auto");
  const sourceId = source?.thread.id;
  const kind = source?.thread.wagentKind;

  const [options, setOptions] = useState<WagentSessionOptions | null>(null);
  const [agents, setAgents] = useState<WagentHarness[]>(
    isHarness(kind) && kind !== "codex" ? ["codex", kind] : ["codex"],
  );
  const [cwd, setCwd] = useState(project?.directory);
  const [workspace, setWorkspace] = useState(project?.workspaceId);
  const workspaceName = project?.workspaceName;
  const [account, setAccount] = useState<string>();
  const [launchSettings, setLaunchSettings] = useState<
    NonNullable<WagentCreation["launchSettings"]>
  >({});
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  const [query, setQuery] = useState({
    connection,
    ...(sourceId && { source: sourceId }),
    harness: isHarness(kind) ? kind : ("codex" as const),
  });
  const { harness } = query;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- load server-owned accounts for the selected agent and ignore late replies
  useEffect(() => {
    let cancelled = false;
    void call({ op: "options", ...query }).then((result) => {
      if (cancelled) return;
      if (result.type !== "options") {
        setError(result.type === "error" ? result.code : "invalid");
        return;
      }
      const value = result.options;
      setAgents((value.harnesses ?? ["codex"]).filter(isHarness));
      setOptions(value);
      setCwd((previous) => previous ?? value.defaultCwd);
      setWorkspace((previous) => {
        if (previous) return previous;
        if (workspaceName) {
          const matches = value.workspaces.filter((group) => group.name === workspaceName);
          return matches.length === 1 ? matches[0]?.id : undefined;
        }
        return (
          value.workspaces.find((w) => w.id === value.defaultWorkspaceId)?.id ??
          value.workspaces[0]?.id
        );
      });
    });
    return () => {
      cancelled = true;
    };
  }, [query, workspaceName]);

  const directories = [...new Set(catalog?.rows.map((row) => row.project.workspaceRoot))].filter(
    Boolean,
  );
  const accounts = (options?.accounts ?? [])
    .filter((row) => row.harness === harness)
    .map((row) => ({ value: row.id, label: row.name, disabled: !row.available }));
  if (harness !== "deepseek")
    accounts.unshift({ value: "auto", label: gt`Automatic`, disabled: false });
  const accountId =
    account ?? (options?.defaultAccountId || (harness === "deepseek" ? "" : "auto"));
  const accountReady = accounts.some((item) => item.value === accountId && !item.disabled);
  const directory = cwd?.trim() ?? "";
  const workspaces = options?.workspaces ?? [];
  const nameCounts = new Map<string, number>();
  for (const { name } of workspaces) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  const missingGroup =
    options && (workspace || workspaceName) && !workspaces.some((group) => group.id === workspace);
  const ready = options && agents.includes(harness) && accountReady && directory && !missingGroup;
  const submit = async () => {
    if (busy || (!pending && !ready)) return;
    setBusy(true);
    setError(null);
    const result = await createOrCheckSession(
      connection,
      pending
        ? undefined
        : {
            harness,
            cwd: directory,
            ...(Object.values(launchSettings).some(Boolean) && { launchSettings }),
            accountId,
            ...(workspace && { workspaceId: workspace }),
            ...(name.trim() && { name: name.trim() }),
          },
    );
    setBusy(false);
    if (result?.sessionId) {
      if (destination !== "auto" && catalog) {
        const picked = catalog.projects.find(
          (p) => p.project.workspaceRoot === directory && p.workspaceId === workspace,
        );
        const preferred = sources
          .flatMap((g) => g.memberProjects)
          .find((p) => p.environmentId === catalog.environmentId && p.id === picked?.project.id);
        const key = "remote:" + (owner ?? catalog.environmentId) + ":" + result.sessionId;
        save((layout) => assignSession(layout, key, destination, preferred?.physicalProjectKey));
      }
      onCreated(result.sessionId);
    } else if (result?.error) setError(result.error);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogPopup showCloseButton={!busy}>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <span className="flex items-center gap-2">
                <WagentIcon className="size-5" />
                <T>New WAgent session</T>
              </span>
            </DialogTitle>
            <DialogDescription>{origin}</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            {!pending && (
              <>
                {index.choices.length > 0 && (
                  <label className="grid gap-1.5 text-sm">
                    <T>Project</T>
                    <select
                      className="h-9 w-full min-w-0 cursor-pointer truncate rounded-md border bg-background px-2"
                      disabled={busy}
                      value={destination}
                      onChange={(e) => setDestination(e.target.value)}
                    >
                      <option value="auto">{gt`Automatic`}</option>
                      <option value="">{gt`No project`}</option>
                      <ProjectOptions projects={index.choices} />
                    </select>
                  </label>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <WagentPicker
                    label={gt`Agent`}
                    value={harness}
                    choices={agents.map((id) => ({ value: id, label: agentFor(id).displayName }))}
                    disabled={busy || (agents.length < 2 && agents.includes(harness))}
                    onChange={(value) => {
                      if (!isHarness(value) || harness === value) return;
                      setOptions(null);
                      setLaunchSettings({});
                      setAccount(undefined);
                      setError(null);
                      setQuery({ ...query, harness: value });
                    }}
                  />
                  <WagentPicker
                    label={gt`Account`}
                    value={accountReady ? accountId : ""}
                    choices={accounts}
                    disabled={busy || !options || !accounts.length}
                    onChange={setAccount}
                  />
                </div>
                {options &&
                  (!agents.includes(harness) || !accounts.some((item) => !item.disabled)) && (
                    <ProblemNotice code="account" />
                  )}
                <div className="grid gap-1.5 text-sm">
                  <label htmlFor="wagent-directory">
                    <T>Remote directory</T>
                  </label>
                  <div className="flex gap-2">
                    <Input
                      id="wagent-directory"
                      value={cwd ?? ""}
                      disabled={busy || cwd === undefined}
                      required
                      maxLength={4096}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(e) => setCwd(e.target.value)}
                    />
                    {directories.length > 0 && (
                      <Menu>
                        <MenuTrigger
                          render={
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              disabled={busy}
                              aria-label={gt`Recent projects`}
                              title={gt`Recent projects`}
                            />
                          }
                        >
                          <FolderOpen />
                        </MenuTrigger>
                        <MenuPopup align="end" className="max-w-[min(28rem,85vw)]">
                          {directories.map((path) => (
                            <MenuItem key={path} onClick={() => setCwd(path)} title={path}>
                              <MenuItemLabel>{path}</MenuItemLabel>
                            </MenuItem>
                          ))}
                        </MenuPopup>
                      </Menu>
                    )}
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="grid gap-1.5 text-sm">
                    <T>Session name</T>
                    <Input
                      autoFocus
                      disabled={busy}
                      value={name}
                      placeholder={gt`Optional`}
                      maxLength={4096}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  {!!workspaces.length && (
                    <WagentPicker
                      label={gt`Workgroup`}
                      value={workspace ?? ""}
                      choices={workspaces.map(({ id, name }) => ({
                        value: id,
                        label: nameCounts.get(name) === 1 ? name : name + " · " + id,
                      }))}
                      disabled={busy}
                      onChange={setWorkspace}
                    />
                  )}
                </div>
                {missingGroup && (
                  <p role="alert" className="text-sm text-destructive">
                    <T>Workgroup unavailable. Choose another workgroup.</T>
                  </p>
                )}
                {options && (
                  <WagentLaunchPermissions
                    harness={harness}
                    options={options}
                    value={launchSettings}
                    onChange={setLaunchSettings}
                    busy={busy}
                  />
                )}
              </>
            )}
            {pending ? (
              <div className="flex flex-col items-start gap-2 text-sm" role="status">
                {busy ? (
                  <T>Working…</T>
                ) : pending.sessionId ? (
                  <T>Session created. Waiting for it to appear in the list.</T>
                ) : (
                  <ProblemNotice code="createUnknown" />
                )}
                <code className="select-text text-xs text-muted-foreground">
                  {pending.requestId}
                </code>
                {!busy && (
                  <div>
                    <Button
                      size="sm"
                      type="button"
                      variant="ghost-muted"
                      onClick={() => {
                        useWagent.setState({ pendingCreation: null });
                        onClose();
                      }}
                    >
                      <span className="whitespace-normal">
                        <T>I checked the session list. Stop tracking this request.</T>
                      </span>
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              error && <ProblemNotice code={error} />
            )}
          </DialogPanel>
          <DialogFooter>
            {onBrowse && (
              <div className="sm:mr-auto">
                <Button type="button" variant="ghost-muted" disabled={busy} onClick={onBrowse}>
                  <MessagesSquare />
                  {gt`Shared sessions`}
                </Button>
              </div>
            )}
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              <T>Cancel</T>
            </Button>
            {!options && error && !pending ? (
              <Button
                type="button"
                onClick={() => {
                  setError(null);
                  setQuery({ ...query });
                }}
              >
                <T>Retry</T>
              </Button>
            ) : (
              <Button
                type="submit"
                aria-label={pending && !busy ? gt`Check status` : gt`Create and open`}
                disabled={busy || (!pending && !ready)}
              >
                {(busy || (!pending && !options)) && <Spinner />}
                {pending && !busy ? gt`Check status` : gt`Create and open`}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
