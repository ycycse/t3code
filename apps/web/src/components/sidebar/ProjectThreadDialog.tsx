import { T, useGT } from "gt-react";
import { useState } from "react";
import { create } from "zustand";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { useClientSettings } from "../../hooks/useSettings";
import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope, EnvironmentId } from "@t3tools/contracts";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { resolveAddProjectPath } from "@t3tools/client-runtime/operations/projects";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { derivePhysicalProjectKey } from "@t3tools/client-runtime/state/project-grouping";
import { isHostPath, resolvePastedPath } from "@t3tools/shared/path";
import { useWorkspaceFolder } from "../../hooks/useOpenLocalWorkspace";
import { m } from "../../i18n/messages";
import { waitForProject } from "../../state/entities";
import { useEnvironment } from "../../state/environments";
import { localEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { useEnvironmentScope } from "../../state/session";
import { useEnvironmentShellHasSnapshot } from "../../state/shell";
import { Input } from "../ui/input";
import { useScratchProject } from "../../hooks/useScratchProject";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogTitle,
  DialogPopup,
  DialogFooter,
} from "../ui/dialog";
import { isWagentEnvironment } from "../wagent/actions";
import { useWagent } from "../wagent/store";
import { WagentSessionDialog } from "../wagent/WagentSessionDialog";
import { useOpenWagent } from "../wagent/WagentSidebar";
import { ProjectOptions } from "./ProjectPicker";
import { type ProjectIndex, assignSession, useProjectLayout } from "./projectDirectories";

export const useProjectThreadTarget = create<string | null>(() => null);
export function newProjectThread(id: string) {
  useProjectThreadTarget.setState(id);
}

export function workspaceOptions(groups: readonly SidebarProjectSnapshot[]) {
  return groups.flatMap((group) =>
    group.memberProjects
      .filter((member) => !member.isScratch && !member.archivedAt)
      .map((member) => ({
        key: member.physicalProjectKey,
        source: group.projectKey,
        member,
        machine: isWagentEnvironment(member.environmentId)
          ? "WAgent"
          : (member.environmentLabel ?? member.environmentId),
        recent: member.id === group.id && member.environmentId === group.environmentId,
        path: member.title + " · " + member.workspaceRoot,
      })),
  );
}

export function ProjectThreadDialog({
  initial,
  index,
  groups,
  onClose,
}: {
  initial: string;
  index: ProjectIndex;
  groups: readonly SidebarProjectSnapshot[];
  onClose: () => void;
}) {
  const gt = useGT();
  const [projectId, setProjectId] = useState(initial);
  const project = index.byId.get(projectId);
  const [picked, setPicked] = useState("");
  const [machine, setMachine] = useState<EnvironmentId | null>(null);
  const [path, setPath] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [remote, setRemote] = useState(false);
  const connection = useWagent((s) => s.connection);
  const enabled = useClientSettings((s) => s.wagentEnabled);
  const catalog = useWagent((s) => (enabled ? s.catalog : null));
  const openWagent = useOpenWagent();
  const [, save] = useProjectLayout();
  const { scratchEnvironmentId, scratchWorkspaceRootFor, openScratchProject } = useScratchProject();
  const scratch = scratchEnvironmentId(null);
  const scratchMachine = useEnvironment(scratch);
  const folder = useWorkspaceFolder();
  const local = useAtomValue(localEnvironmentIdAtom);
  const options = workspaceOptions(groups);
  const preferred =
    options.find((w) => w.key === project?.preferred) ??
    options.find((w) => w.recent && project?.sources.includes(w.source)) ??
    options.find((w) => project?.sources.includes(w.source));
  const machines = new Map(options.map((w) => [w.member.environmentId as string, w.machine]));
  if (local && !machines.has(local)) machines.set(local, gt`Local`);
  if (scratch && !machines.has(scratch)) machines.set(scratch, scratchMachine?.label ?? scratch);
  if (connection && catalog) machines.set(catalog.environmentId, "WAgent");
  const environment =
    machine ||
    preferred?.member.environmentId ||
    local ||
    scratch ||
    options[0]?.member.environmentId ||
    catalog?.environmentId;
  const places = options.filter((w) => w.member.environmentId === environment);
  const shared = !!catalog && !!connection && environment === catalog.environmentId;
  const target = useEnvironment(shared ? null : (environment ?? null));
  const hasSnapshot = useEnvironmentShellHasSnapshot(target?.environmentId ?? null);
  const canOperate = useEnvironmentScope(
    target?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const platform = target?.serverConfig?.environment.platform.os;
  const canAdd =
    canOperate && hasSnapshot && !!platform && target?.connection.phase === "connected";
  const browse = canAdd && environment === local ? window.desktopBridge?.pickFolder : undefined;
  const scratchRoot = scratchWorkspaceRootFor(target?.environmentId ?? null);
  const directory =
    picked ||
    places.find((w) => w.key === preferred?.key)?.key ||
    (scratchRoot ? "scratch" : (places[0]?.key ?? "custom"));
  const current = places.find((w) => w.key === directory);
  const custom = directory === "custom";
  function resetDirectory() {
    setPicked("");
    setPath("");
    setError(null);
  }
  const entry = shared && catalog?.projects.find((p) => p.project.id === current?.member.id);
  if (remote && shared && connection)
    return (
      <WagentSessionDialog
        connection={connection}
        sidebarProject={projectId}
        {...(entry && {
          project: {
            directory: entry.project.workspaceRoot,
            workspaceName: entry.workspace,
            workspaceId: entry.workspaceId,
          },
        })}
        onClose={onClose}
        onCreated={(id) => {
          onClose();
          void openWagent(id);
        }}
      />
    );
  async function chooseFolder() {
    if (!browse || !local) return;
    try {
      const selected = await browse({
        initialPath: current?.member.workspaceRoot ?? null,
        targetEnvironmentId: local,
      });
      if (!selected) return;
      setPath(selected);
      setPicked("custom");
      setError(null);
    } catch (cause) {
      setError(thrownErrorMessage(cause, m) ?? gt`An error occurred.`);
    }
  }
  async function resolveWorkspace() {
    if (!environment) return null;
    if (!custom) {
      return directory === "scratch" && scratchRoot
        ? openScratchProject(environment)
        : current?.member;
    }
    if (!canAdd || !platform) return null;
    const resolved = resolveAddProjectPath({ rawPath: path, platform }, m);
    if (!resolved.ok) throw new Error(resolved.error);
    if (!isHostPath(path.trim()))
      throw new Error(gt`Enter an absolute path or a path starting with ~/.`);
    const existing = folder.findProject(environment, resolved.path);
    if (isScratchProject(existing ?? { workspaceRoot: resolved.path }, scratchRoot))
      throw new Error(gt`This folder is reserved for automatic folders. Choose a different path.`);
    if (existing) return existing;
    try {
      const id = await folder.createProject(environment, resolved.path, true);
      return await waitForProject(scopeProjectRef(environment, id));
    } catch (cause) {
      throw new Error(gt`Could not open this folder. Check the path and your permissions.`, {
        cause,
      });
    }
  }
  async function startLocalThread() {
    const workspace = await resolveWorkspace();
    if (!workspace) return;
    const draft = await folder.openThread(scopeProjectRef(workspace.environmentId, workspace.id));
    if (!draft) return;
    save((layout) =>
      assignSession(
        layout,
        workspace.environmentId + ":" + draft.threadId,
        projectId,
        workspace.isScratch ? undefined : derivePhysicalProjectKey(workspace),
      ),
    );
    onClose();
  }
  function createThread() {
    if (busy) return;
    if (shared) {
      setRemote(true);
      return;
    }
    setBusy(true);
    setError(null);
    void startLocalThread()
      .catch((cause: unknown) => setError(thrownErrorMessage(cause, m) ?? gt`An error occurred.`))
      .finally(() => setBusy(false));
  }
  const valid =
    shared ||
    (custom ? canAdd && !!path.trim() : !!current || (directory === "scratch" && !!scratchRoot));
  const control =
    "h-9 w-full min-w-0 cursor-pointer truncate rounded-md border bg-background px-2 text-sm text-foreground";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            <T>New thread</T>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <fieldset disabled={busy} className="grid min-w-0 gap-3 text-xs text-muted-foreground">
            <label className="grid gap-1.5">
              <T>Project</T>
              <select
                className={control}
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  resetDirectory();
                  setMachine(null);
                }}
              >
                <option value="">{gt`No project`}</option>
                <ProjectOptions projects={index.choices} />
              </select>
            </label>
            <label className="grid gap-1.5">
              <T>Run on</T>
              <select
                className={control}
                value={environment ?? ""}
                onChange={(e) => {
                  setMachine(EnvironmentId.make(e.target.value));
                  resetDirectory();
                }}
              >
                {Array.from(machines, ([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {!shared && (
              <div className="grid min-w-0 gap-1.5">
                <label htmlFor="working-directory">
                  <T>Working directory</T>
                </label>
                <div className="flex min-w-0 gap-2">
                  <select
                    id="working-directory"
                    className={control}
                    value={directory}
                    onChange={(e) => {
                      setPicked(e.target.value);
                      setError(null);
                    }}
                  >
                    {places.map((w) => (
                      <option key={w.key} value={w.key}>
                        {w.path}
                      </option>
                    ))}
                    {scratchRoot && <option value="scratch">{gt`Automatic folder`}</option>}
                    <option
                      value="custom"
                      disabled={!canAdd}
                    >{gt`Enter or create a folder…`}</option>
                  </select>
                  {browse && (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9"
                      onClick={() => void chooseFolder()}
                    >{gt`Browse…`}</Button>
                  )}
                </div>
                {custom && (
                  <>
                    <Input
                      aria-label={gt`Folder path`}
                      placeholder="~/projects/my-app"
                      value={path}
                      onChange={(e) => {
                        setPath(resolvePastedPath(path, e.target.value));
                        setError(null);
                      }}
                      onKeyDown={(e) => {
                        if (valid && e.key === "Enter" && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          createThread();
                        }
                      }}
                    />
                    <p>{gt`Missing folders are created when you start the thread.`}</p>
                  </>
                )}
                {directory === "scratch" && scratchRoot && (
                  <p className="leading-relaxed">
                    {gt`On first send, T3 creates a separate folder here. Files stay after you close the thread.`}
                    <span className="block break-all font-mono text-2xs">{scratchRoot}</span>
                  </p>
                )}
              </div>
            )}
            {error && (
              <p className="break-words text-destructive" role="alert">
                {error}
              </p>
            )}
          </fieldset>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button disabled={busy || !valid} onClick={createThread}>
            {shared ? gt`Continue` : gt`Create`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
