import { useNavigate, useLocation } from "@tanstack/react-router";
import {
  scopedProjectKey,
  scopeProjectRef,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type {
  EnvironmentThreadShell,
  EnvironmentProject,
} from "@t3tools/client-runtime/state/models";
import { EnvironmentId } from "@t3tools/contracts";
import { useGT, T } from "gt-react";
import { ArrowUpRightIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { useComposerDraftStore } from "../../composerDraftStore";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useThreadRouteRef } from "../../hooks/useThreadRouteTarget";
import { useClientSettings } from "../../hooks/useSettings";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import { TerminalQuoteDialog } from "../terminal/TerminalQuoteDialog";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { useOpenWagent } from "../wagent/WagentSidebar";
import { WagentSessionDialog } from "../wagent/WagentSessionDialog";
import { setDraft, useWagent } from "../wagent/store";
import { type Source } from "./model";
import { useNotebook } from "./store";

function sourceOf(thread: EnvironmentThreadShell, remote: boolean): Source {
  return {
    ref: scopeThreadRef(thread.environmentId, thread.id),
    title: thread.title,
    updatedAt: thread.updatedAt,
    remote,
    ...(thread.latestRun && { runId: thread.latestRun.runId }),
  };
}

export function useNoteLinks() {
  const local = useVisibleThreadShells();
  const projects = useProjects();
  const enabled = useClientSettings((s) => s.wagentEnabled);
  const catalog = useWagent((s) => (enabled ? s.catalog : null));
  // Companion assigns a new connection id at each login. Resolve links only for the same account.
  const account = useWagent((s) => s.organizationKey);
  const stableId = (id: EnvironmentId) =>
    catalog?.environmentId === id && account ? EnvironmentId.make(account) : id;
  const projectKey = (p: EnvironmentProject) =>
    scopedProjectKey(scopeProjectRef(stableId(p.environmentId), p.id));
  const stableSource = (s: Source): Source => ({
    ...s,
    ref: scopeThreadRef(stableId(s.ref.environmentId), s.ref.threadId),
  });
  const selected = useWagent((s) => s.selected);
  const onRemote = useLocation({ select: (location) => location.pathname === "/wagent" });
  const route = useThreadRouteRef();
  const remote = onRemote ? catalog?.rows.find((r) => r.thread.id === selected) : null;
  const current =
    remote?.thread ??
    (route
      ? local.find((t) => t.environmentId === route.environmentId && t.id === route.threadId)
      : undefined);
  const threads = new Map(
    [...local, ...(catalog?.rows.map((row) => row.thread) ?? [])].map((t) => [
      scopedThreadKey(scopeThreadRef(stableId(t.environmentId), t.id)),
      t,
    ]),
  );
  return {
    enabled,
    stableSource,
    projectKey,
    threads,
    projects: [...projects, ...(catalog?.projects.map((g) => g.project) ?? [])],
    projectName:
      remote?.project.title ??
      projects.find((p) => p.id === current?.projectId && p.environmentId === current.environmentId)
        ?.title,
    source: current ? stableSource(sourceOf(current, !!remote)) : undefined,
    project: current
      ? scopedProjectKey(scopeProjectRef(stableId(current.environmentId), current.projectId))
      : "",
  };
}
export type Links = ReturnType<typeof useNoteLinks>;

export function ThreadLink({
  source,
  links,
  agent,
}: {
  source: Source;
  links: Links;
  agent?: string;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const openRemote = useOpenWagent();
  const draft = useComposerDraftStore((s) =>
    source.draftId ? s.getDraftSession(source.draftId) : null,
  );
  const awaitingSend = useComposerDraftStore(
    (s) =>
      !!agent &&
      !source.remote &&
      !!s.getComposerDraft(source.draftId ?? source.ref)?.prompt.includes(agent),
  );
  const remoteDraft = useWagent(
    (s) => !!agent && source.remote && !!s.drafts.get(source.ref.threadId)?.text.includes(agent),
  );
  const thread = links.threads.get(scopedThreadKey(source.ref));
  if (source.remote && !links.enabled) return null;
  function status() {
    if (!thread) return draft ? gt`Draft` : gt`Unavailable`;
    if (awaitingSend || remoteDraft) return gt`Draft`;
    if (thread.hasPendingApprovals || thread.hasPendingUserInput) return gt`Needs attention`;
    const run = thread.latestRun;
    if (run && ["starting", "preparing", "queued", "running", "waiting"].includes(run.status))
      return gt`Working`;
    if (source.remote && thread.updatedAt !== source.updatedAt) return gt`Review updates`;
    if (run && run.runId !== source.runId)
      return run.status === "completed" ? gt`Ready for review` : gt`Stopped`;
    return gt`Draft`;
  }
  return (
    <button
      type="button"
      className="flex min-w-0 items-center gap-1 text-left text-xs text-muted-foreground hover:text-foreground disabled:opacity-60"
      disabled={!thread && !draft}
      onClick={() => {
        useNotebook.setState({ page: "closed" });
        if (source.remote) void openRemote(source.ref.threadId);
        else if (!thread && draft && source.draftId)
          void navigate({ to: "/draft/$draftId", params: { draftId: source.draftId } });
        else
          void navigate({
            to: "/$environmentId/$threadId",
            params: buildThreadRouteParams(source.ref),
          });
      }}
    >
      <ArrowUpRightIcon className="size-3 shrink-0" />
      <span className="truncate">{thread?.title || source.title}</span>
      {agent && <span className="shrink-0 text-primary">{status()}</span>}
    </button>
  );
}

export interface Quote {
  text: string;
  project: string;
  linked: (source: Source) => void;
}
export function QuotePicker({
  quote,
  links,
  close,
}: {
  quote: Quote;
  links: Links;
  close: () => void;
}) {
  const gt = useGT();
  const create = useNewThreadHandler();
  const openRemote = useOpenWagent();
  const connection = useWagent((s) => s.connection);
  const catalog = useWagent((s) => s.catalog);
  const [creating, setCreating] = useState(false);
  const project = links.projects.find((p) => links.projectKey(p) === quote.project);
  const group = catalog?.projects.find((g) => links.projectKey(g.project) === quote.project);
  function finish(source: Source) {
    quote.linked(links.stableSource(source));
    close();
    useNotebook.setState({ page: "closed" });
  }
  if (creating && group && connection && links.enabled)
    return (
      <WagentSessionDialog
        connection={connection}
        project={{
          directory: group.project.workspaceRoot,
          workspaceId: group.workspaceId,
          workspaceName: group.workspace,
        }}
        onClose={close}
        onCreated={(id) => {
          const state = useWagent.getState();
          const row = state.catalog?.rows.find((r) => r.thread.id === id);
          if (!row || state.connection !== connection || state.drafts.get(id)?.status) return;
          const previous = state.drafts.get(id)?.text;
          setDraft(id, { text: previous ? previous + "\n\n" + quote.text : quote.text });
          finish(sourceOf(row.thread, true));
          void openRemote(id);
        }}
      />
    );
  return (
    <TerminalQuoteDialog note={{ text: quote.text, linked: finish }} onClose={close}>
      {project && (
        <div className="mb-2 flex min-w-0 items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={creating}
            onClick={async () => {
              setCreating(true);
              if (group) return;
              try {
                const draft = await create(scopeProjectRef(project.environmentId, project.id), {
                  prompt: quote.text,
                });
                if (draft)
                  finish({
                    ref: scopeThreadRef(project.environmentId, draft.threadId),
                    remote: false,
                    draftId: draft.draftId,
                    title: gt`New thread`,
                    updatedAt: "",
                  });
              } catch {
                toastManager.add({
                  type: "error",
                  title: gt`New thread`,
                  description: gt`An error occurred.`,
                });
              }
              setCreating(false);
            }}
          >
            <PlusIcon />
            <T>New thread</T>
          </Button>
          <span className="truncate text-xs text-muted-foreground">{project.title}</span>
        </div>
      )}
    </TerminalQuoteDialog>
  );
}
