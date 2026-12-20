import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useClientSettings } from "../../hooks/useSettings";
import { useWagent } from "../wagent/store";
import { wagentFolders } from "../wagent/WagentSidebar";
import {
  projectIndex,
  projectPath,
  type SidebarProject,
  useProjectLayout,
} from "./projectDirectories";

export function useProjectChoices(groups: readonly SidebarProjectSnapshot[]) {
  const enabled = useClientSettings((s) => s.wagentEnabled);
  const remote = useWagent((s) => (enabled ? s.catalog : null));
  const account = useWagent((s) => s.organizationKey);
  const { folders, resolveProjectKey } = wagentFolders(remote, account);
  const [layout, save] = useProjectLayout(resolveProjectKey);
  const sources = [...pickableProjectGroups(groups), ...folders];
  return {
    layout,
    save,
    sources,
    hasRemote: folders.length > 0,
    index: projectIndex(layout, sources),
  };
}

export function projectTitle(projects: readonly SidebarProject[], id: string) {
  return projectPath(projects, id)
    .map((p) => p.name)
    .join(" / ");
}

export function ProjectOptions({
  projects,
  except,
}: {
  projects: readonly SidebarProject[];
  except?: string | undefined;
}) {
  return projects.map((p) => {
    const path = projectPath(projects, p.id);
    if (except && path.some((node) => node.id === except)) return null;
    return (
      <option key={p.id} value={p.id}>
        {path.map((node) => node.name).join(" / ")}
      </option>
    );
  });
}
