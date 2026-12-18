import { getClientSettings } from "../../hooks/useSettings";
import { useNavigate } from "@tanstack/react-router";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useGT } from "gt-react";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { SidebarHeaderIconButton } from "../sidebar/SidebarThreadHeader";
import { useSidebarMobile } from "../ui/sidebar";
import { WagentIcon } from "./WagentIcon";
import { WagentSessionDialog } from "./WagentSessionDialog";
import { refreshCatalog, organizeWagent, useWagent } from "./store";

export function useOpenWagent() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  return (id: string | null) => {
    if (!getClientSettings().wagentEnabled) return Promise.resolve();
    const { catalog, marks } = useWagent.getState();
    const row = catalog?.rows.find(({ thread }) => thread.id === id);
    if (row && (row.thread.unread || marks.get(row.thread.id)?.manualUnread)) {
      organizeWagent(scopeThreadRef(row.thread.environmentId, row.thread.id), { type: "read" });
    }
    useWagent.setState({ selected: id, side: null });
    if (isMobile) setOpenMobile(false);
    return navigate({ to: "/wagent" });
  };
}

export function WagentConnectionButton({ onOpen }: { onOpen: () => void }) {
  const gt = useGT();
  const open = useOpenWagent();
  const connection = useWagent((s) => s.connection);
  const [creating, setCreating] = useState<string | null>(null);
  const error = useWagent((s) => s.error);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep catalog status fresh even during sidebar search
  useEffect(() => {
    if (!connection) return;
    const refresh = () => {
      if (!document.hidden) void refreshCatalog(connection);
    };
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [connection]);
  const showSessions = (id: string | null) => {
    setCreating(null);
    onOpen();
    void open(id);
  };
  return (
    <>
      <SidebarHeaderIconButton
        label={connection ? gt`New WAgent session` : gt`Connect to WAgent`}
        onClick={() => {
          if (connection) return setCreating(connection);
          showSessions(null);
        }}
      >
        <WagentIcon />
        {connection && (
          <span className="absolute right-0.5 bottom-0.5 rounded-full bg-sidebar">
            <Plus className="size-2.5" strokeWidth={3} />
          </span>
        )}
        {error && <span className="absolute right-1 top-1 size-1.5 rounded-full bg-warning" />}
      </SidebarHeaderIconButton>
      {connection && creating === connection && (
        <WagentSessionDialog
          connection={connection}
          onClose={() => setCreating(null)}
          onBrowse={() => showSessions(useWagent.getState().selected)}
          onCreated={showSessions}
        />
      )}
    </>
  );
}

export function wagentFolder(
  project: EnvironmentProject,
  label: string,
  account: string | null,
): SidebarProjectSnapshot {
  const projectKey = (account ?? project.environmentId) + ":" + project.id;
  return {
    ...project,
    projectKey,
    displayName: project.title,
    groupedProjectCount: 1,
    environmentPresence: "remote-only",
    allRemoteMembersAreDesktopLocal: false,
    allRemoteMembersAreWsl: false,
    memberProjects: [{ ...project, physicalProjectKey: projectKey, environmentLabel: label }],
    memberProjectRefs: [scopeProjectRef(project.environmentId, project.id)],
    remoteEnvironmentLabels: [label],
    pinned: false,
    archived: false,
  };
}
