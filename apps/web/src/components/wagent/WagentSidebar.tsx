import { getClientSettings } from "../../hooks/useSettings";
import { useNavigate } from "@tanstack/react-router";
import { deriveProjectIdentity } from "../../projectIdentity";
import { wagentProjectKey, type WagentThreads } from "./adapter";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useGT } from "gt-react";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { SidebarHeaderIconButton } from "../sidebar/SidebarThreadHeader";
import { useSidebarMobile } from "../ui/sidebar";
import { WagentIcon } from "./WagentIcon";
import { WagentSessionDialog } from "./WagentSessionDialog";
import { restoreWagent, refreshCatalog, organizeWagent, useWagent } from "./store";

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
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- After desktop settings hydration, ask main to restore the sidebar's remote catalog once.
  useEffect(() => {
    void restoreWagent();
  }, []);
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

// Companion indexes sessions by directory. A sidebar project follows the workgroup
// across those directories, but each thread keeps its own physical project for files.
export function wagentFolders(catalog: WagentThreads | null, account: string | null) {
  const folders: SidebarProjectSnapshot[] = [];
  if (!catalog) return { folders, resolveProjectKey: undefined };
  const owner = account ?? catalog.environmentId;
  const resolveProjectKey = (key: string) => wagentProjectKey(owner, key);
  const byKey = new Map<string, WagentThreads["projects"]>();
  for (const entry of catalog.projects) {
    const key = resolveProjectKey(owner + ":" + entry.project.id);
    const members = byKey.get(key);
    if (members) members.push(entry);
    else byKey.set(key, [entry]);
  }
  for (const [projectKey, members] of byKey) {
    // Use the most recent directory for +, even if another directory sorts first.
    const recent = members.reduce((a, b) => (a.latestActivity >= b.latestActivity ? a : b));
    const displayName = recent.workspace || recent.name;
    const { monogram, color } = deriveProjectIdentity(displayName);
    folders.push({
      ...recent.project,
      projectKey,
      displayName,
      title: displayName,
      projectIcon: { kind: "monogram", text: monogram, color },
      groupedProjectCount: members.length,
      environmentPresence: "remote-only",
      allRemoteMembersAreDesktopLocal: false,
      allRemoteMembersAreWsl: false,
      memberProjects: members.map(({ project }) => ({
        ...project,
        physicalProjectKey: owner + ":" + project.id,
        environmentLabel: catalog.label,
      })),
      memberProjectRefs: members.map(({ project }) =>
        scopeProjectRef(project.environmentId, project.id),
      ),
      remoteEnvironmentLabels: [catalog.label],
      pinned: false,
      archived: false,
    });
  }
  return { folders, resolveProjectKey };
}
