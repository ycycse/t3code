import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { findExistingAddProject } from "@t3tools/client-runtime/operations/projects";
import { inferProjectTitleFromPath } from "@t3tools/client-runtime/state/projects";
import { useAtomValue } from "@effect/atom-react";
import type {
  DesktopAppActivationRequest,
  EnvironmentId,
  ScopedProjectRef,
} from "@t3tools/contracts";
import { msg } from "gt-react";

import { handleDesktopAppActivationRequest } from "../desktopAppActivation";
import { m } from "../i18n/messages";
import { newProjectId } from "../lib/utils";
import { readProject, readProjects, waitForProject } from "../state/entities";
import { useEnvironment } from "../state/environments";
import { localEnvironmentIdAtom } from "../state/primaryEnvironment";
import { projectEnvironment } from "../state/projects";
import { useEnvironmentShellHasSnapshot } from "../state/shell";
import { useAtomCommand } from "../state/use-atom-command";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { reportProjectFailure } from "./useProjectGroupUpdate";
import { useNewThreadHandler } from "./useHandleNewThread";

export function useWorkspaceFolder() {
  const create = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const update = useOrchestrationCommand(projectEnvironment.update, { label: "project unarchive" });
  const start = useNewThreadHandler();

  const findProject = (environmentId: EnvironmentId, path: string) =>
    findExistingAddProject({ projects: readProjects(), environmentId, path });
  const createProject = async (
    environmentId: EnvironmentId,
    workspaceRoot: string,
    createWorkspaceRootIfMissing = false,
  ) => {
    const projectId = newProjectId();
    const result = await create({
      environmentId,
      input: {
        projectId,
        title: inferProjectTitleFromPath(workspaceRoot),
        workspaceRoot,
        createWorkspaceRootIfMissing,
        defaultModelSelection: null,
      },
    });
    if (result._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      throw error instanceof Error
        ? error
        : new Error(m(msg("T3 Code could not add the project.")));
    }
    return projectId;
  };
  const openThread = (ref: ScopedProjectRef) => {
    if (readProject(ref)?.archivedAt != null) {
      void update({
        environmentId: ref.environmentId,
        input: { projectId: ref.projectId, archived: false },
      }).then((result) => reportProjectFailure(m(msg("Failed to unarchive project")), result));
    }
    return start(ref);
  };
  return { findProject, createProject, openThread };
}

/** Existing folders opened from the CLI or dropped on the sidebar must already exist. */
export function useOpenLocalWorkspace() {
  const local = useEnvironment(useAtomValue(localEnvironmentIdAtom));
  const folder = useWorkspaceFolder();
  const shellHasSnapshot = useEnvironmentShellHasSnapshot(local?.environmentId ?? null);
  const target =
    local?.connection.phase === "connected" && local.serverConfig !== null
      ? { environmentId: local.environmentId, platform: local.serverConfig.environment.platform.os }
      : null;
  const open = (request: DesktopAppActivationRequest) =>
    handleDesktopAppActivationRequest(request, {
      ...folder,
      getTarget: () => target,
      waitForProject: async (ref) => {
        await waitForProject(ref);
      },
    });
  return { ready: target !== null && shellHasSnapshot, open };
}
