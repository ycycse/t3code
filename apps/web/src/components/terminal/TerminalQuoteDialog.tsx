import type { ReactNode } from "react";
import type { Source } from "../notes/model";
import { useNavigate } from "@tanstack/react-router";
import {
  scopedProjectKey,
  scopeProjectRef,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { filterSearchableThreads } from "@t3tools/client-runtime/state/thread-search";
import { T, useGT } from "gt-react";
import { MessageSquareIcon } from "lucide-react";
import { useState } from "react";
import { useComposerDraftStore } from "../../composerDraftStore";
import {
  formatTerminalContextLabel,
  type TerminalContextSelection,
} from "../../lib/terminalContext";
import { randomUUID } from "../../lib/utils";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { useEnvironmentIdentities } from "../../state/environments";
import { buildThreadRouteParams } from "../../threadRoutes";
import { threadLinkMatcher } from "../ThreadLinkPicker.logic";
import { Command, CommandInput, CommandItem, CommandList } from "../ui/command";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { PickerRowContent } from "../ui/picker-row-content";
import { useClientSettings } from "../../hooks/useSettings";
import { useOpenWagent } from "../wagent/WagentSidebar";
import { WagentIcon } from "../wagent/WagentIcon";
import { readWagentThread, setDraft, useWagent } from "../wagent/store";

// A log can itself contain Markdown fences.
function appendExcerpt(prompt: string, selection: TerminalContextSelection) {
  const longest = selection.text.match(/`+/gu)?.reduce((n, run) => Math.max(n, run.length), 2) ?? 2;
  const fence = "`".repeat(longest + 1);
  return (
    (prompt ? prompt + "\n\n" : "") +
    formatTerminalContextLabel(selection) +
    "\n" +
    fence +
    "text\n" +
    selection.text +
    "\n" +
    fence +
    "\n"
  );
}

export function TerminalQuoteDialog({
  selection,
  note,
  children,
  onClose,
}: { onClose: () => void; children?: ReactNode } & (
  | { selection: TerminalContextSelection; note?: never }
  | {
      selection?: never;
      note: { linkOnly?: boolean; text: string; linked: (source: Source) => void };
    }
)) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const openWagent = useOpenWagent();
  const threads = useVisibleThreadShells();
  const projects = useProjects();
  const hosts = useEnvironmentIdentities();
  const enabled = useClientSettings((s) => s.wagentEnabled);
  const catalog = useWagent((state) => (enabled ? state.catalog : null));
  const drafts = useWagent((state) => state.drafts);
  const marks = useWagent((state) => state.marks);
  const projectNames = new Map(
    projects.map((project) => [
      scopedProjectKey(scopeProjectRef(project.environmentId, project.id)),
      project.title,
    ]),
  );
  const hostNames = new Map(hosts.map((host) => [host.environmentId, host.label]));
  const matches = threadLinkMatcher(query);
  const candidates = [
    ...filterSearchableThreads(threads).map((thread) => ({
      thread,
      title: thread.title,
      remote: false,
      description: [
        hostNames.get(thread.environmentId),
        projectNames.get(scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId))),
      ]
        .filter(Boolean)
        .join(" · "),
    })),
    ...(catalog?.rows ?? []).map(({ thread, project }) => ({
      thread,
      title: marks.get(thread.id)?.alias || thread.title,
      remote: true,
      description: ["WAgent", catalog?.label, project.title].join(" · "),
    })),
  ]
    .filter(({ title, description }) => matches(title + " " + description))
    .sort((a, b) => b.thread.updatedAt.localeCompare(a.thread.updatedAt));

  function add({ thread, remote }: (typeof candidates)[number]) {
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    const source = {
      ref,
      remote,
      title: thread.title,
      updatedAt: thread.updatedAt,
      ...(thread.latestRun ? { runId: thread.latestRun.runId } : {}),
    };
    if (note?.linkOnly) {
      note.linked(source);
      onClose();
      return;
    }
    const store = useComposerDraftStore.getState();
    const append = (prompt: string) => [prompt, note?.text].filter(Boolean).join("\n\n");
    if (remote) {
      const draft = useWagent.getState().drafts.get(thread.id);
      if (!readWagentThread(ref) || draft?.status) return;
      setDraft(thread.id, {
        images: draft?.images,
        text: selection ? appendExcerpt(draft?.text ?? "", selection) : append(draft?.text ?? ""),
      });
      void openWagent(thread.id);
    } else {
      if (note) store.setPrompt(ref, append(store.getComposerDraft(ref)?.prompt ?? ""));
      else
        store.addTerminalContexts(ref, [
          {
            ...selection,
            id: randomUUID(),
            threadId: thread.id,
            createdAt: new Date().toISOString(),
          },
        ]);
      void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
    }
    note?.linked(source);
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{note?.linkOnly ? gt`Link thread` : gt`Add to chat`}</DialogTitle>
          <DialogDescription>
            {note?.linkOnly ? (
              gt`Choose a thread`
            ) : note ? (
              <T>Choose a draft. Nothing is sent yet.</T>
            ) : (
              <T>Choose a draft. Only the selected output will be added. Nothing is sent yet.</T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {!note?.linkOnly && (
            <pre className="mb-3 max-h-28 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
              {selection?.text ?? note?.text}
            </pre>
          )}
          {children}
          <Command
            mode="none"
            value={query}
            onValueChange={setQuery}
            aria-label={gt`Choose a thread`}
          >
            <CommandInput placeholder={gt`Search threads or projects...`} />
            <CommandList className="max-h-72 overflow-y-auto">
              {candidates.length === 0 && (
                <div role="status" className="py-6 text-center text-sm text-muted-foreground">
                  <T>No active threads found.</T>
                </div>
              )}
              {candidates.slice(0, 100).map((item) => {
                const key = scopedThreadKey(
                  scopeThreadRef(item.thread.environmentId, item.thread.id),
                );
                return (
                  <CommandItem
                    key={key}
                    value={key}
                    disabled={
                      !note?.linkOnly && item.remote && Boolean(drafts.get(item.thread.id)?.status)
                    }
                    onClick={() => add(item)}
                  >
                    <PickerRowContent
                      icon={item.remote ? <WagentIcon /> : <MessageSquareIcon className="size-4" />}
                      title={<span className="truncate">{item.title || gt`Untitled thread`}</span>}
                      description={
                        <span className="truncate text-xs text-muted-foreground">
                          {item.description}
                        </span>
                      }
                    />
                  </CommandItem>
                );
              })}
            </CommandList>
          </Command>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
