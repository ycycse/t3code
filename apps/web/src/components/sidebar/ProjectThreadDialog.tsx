import { T, useGT } from "gt-react";
import { useState } from "react";
import { create } from "zustand";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { useClientSettings } from "../../hooks/useSettings";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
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
  const [machine, setMachine] = useState("");
  const [remote, setRemote] = useState(false);
  const connection = useWagent((s) => s.connection);
  const enabled = useClientSettings((s) => s.wagentEnabled);
  const catalog = useWagent((s) => (enabled ? s.catalog : null));
  const openWagent = useOpenWagent();
  const [, save] = useProjectLayout();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();
  const scratch = scratchEnvironmentId(null);
  const start = useNewThreadHandler();
  const options = workspaceOptions(groups);
  const preferred =
    options.find((w) => w.key === project?.preferred) ??
    options.find((w) => w.recent && project?.sources.includes(w.source)) ??
    options.find((w) => project?.sources.includes(w.source));
  const machines = new Map(options.map((w) => [w.member.environmentId as string, w.machine]));
  if (scratch && !machines.has(scratch)) machines.set(scratch, gt`Local`);
  if (connection && catalog) machines.set(catalog.environmentId, "WAgent");
  const environment =
    machine ||
    preferred?.member.environmentId ||
    scratch ||
    options[0]?.member.environmentId ||
    catalog?.environmentId;
  const places = options.filter((w) => w.member.environmentId === environment);
  const current =
    places.find((w) => w.key === (picked || preferred?.key)) ??
    (picked === "scratch" || environment === scratch ? undefined : places[0]);
  const shared = !!catalog && !!connection && environment === catalog.environmentId;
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
  async function createThread() {
    if (shared) {
      setRemote(true);
      return;
    }
    const workspace =
      current?.member ??
      (scratch && environment === scratch ? await openScratchProject(scratch) : null);
    if (!workspace) return;
    const draft = await start(scopeProjectRef(workspace.environmentId, workspace.id));
    if (draft)
      save((layout) =>
        assignSession(
          layout,
          workspace.environmentId + ":" + draft.threadId,
          projectId,
          current?.key,
        ),
      );
    onClose();
  }
  const control =
    "h-9 w-full min-w-0 cursor-pointer truncate rounded-md border bg-background px-2 text-sm text-foreground";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            <T>New thread</T>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="grid gap-3 text-xs text-muted-foreground">
            <label className="grid gap-1.5">
              <T>Project</T>
              <select
                className={control}
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setPicked("");
                  setMachine("");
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
                  setMachine(e.target.value);
                  setPicked("");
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
              <label className="grid gap-1.5">
                <T>Working directory</T>
                <select
                  className={control}
                  value={current?.key ?? "scratch"}
                  onChange={(e) => setPicked(e.target.value)}
                >
                  {places.map((w) => (
                    <option key={w.key} value={w.key}>
                      {w.path}
                    </option>
                  ))}
                  {scratch && environment === scratch && (
                    <option value="scratch">{gt`Temporary directory`}</option>
                  )}
                </select>
              </label>
            )}
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button
            disabled={!shared && !current && (!scratch || scratch !== environment)}
            onClick={() => void createThread()}
          >
            {shared ? gt`Continue` : gt`Create`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
