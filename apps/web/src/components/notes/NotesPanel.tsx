import { useEffect, useState } from "react";
import { T, useGT } from "gt-react";
import {
  CodeIcon,
  EllipsisIcon,
  LinkIcon,
  MessageSquarePlusIcon,
  FolderOpenIcon,
  ChevronLeftIcon,
  DownloadIcon,
  ListChecksIcon,
  Maximize2Icon,
  Minimize2Icon,
  NotebookPenIcon,
  PinIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { observeResize } from "../../lib/observeResize";
import { useNowMinute } from "../../hooks/useNowMinute";
import * as Schema from "effect/Schema";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useResizeDrag } from "../../hooks/useResizeDrag";
import { Menu, MenuTrigger, MenuItem, MenuPopup, MenuSeparator } from "../ui/menu";
import { NoteTree } from "./NoteTree";
import { NoteMarkdown } from "./NoteMarkdown";
import { noteFolders } from "./folders";
import { markdown, notePath } from "./files";
import { Button } from "../ui/button";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "../chat/composerFocusRedirect";

import { toastManager } from "../ui/toast";
import { Choice, TaskRow, type RowProps } from "./TaskRow";
import { type Note, type Filter, type Source, inFilter, localMinute } from "./model";
import {
  changeNote,
  closeNotes,
  createNote,
  deleteNote,
  loadNotes,
  showNote,
  useNotebook,
} from "./store";
import { QuotePicker, ThreadLink, type Quote, useNoteLinks } from "./links";

function titleOf(note: Note, untitled: string) {
  return (
    note.title.trim() ||
    note.body
      .split("\n")
      .find((line) => line.trim() && !line.startsWith("```"))
      ?.replace(/^(- \[[ xX]\] |#+ )/u, "")
      .slice(0, 70) ||
    untitled
  );
}

function Progress({ note }: { note: Note }) {
  const tasks = note.tasks.filter((t) => t.text);
  if (!tasks.length) return null;
  const done = tasks.filter((t) => t.done).length;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-normal text-muted-foreground tabular-nums">
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="size-3.5 -rotate-90"
        fill="none"
        strokeWidth="3"
      >
        <circle cx="10" cy="10" r="8" stroke="currentColor" opacity=".22" />
        {done > 0 && (
          <circle
            cx="10"
            cy="10"
            r="8"
            pathLength="100"
            className={done === tasks.length ? "text-success" : "text-primary"}
            stroke="currentColor"
            strokeDasharray={String((100 * done) / tasks.length) + " 100"}
          />
        )}
      </svg>
      {done}/{tasks.length}
    </span>
  );
}

// The native chat titlebar is fixed to the window. Follow the panel's actual
// width, including CSS clamps and drag previews, without re-rendering chat.
function reserveNotesWidth(panel: HTMLElement) {
  const root = panel.ownerDocument.documentElement;
  const measure = () =>
    root.style.setProperty("--notes-width", panel.getBoundingClientRect().width + "px");
  const unobserve = observeResize(panel, measure);
  measure();
  return () => {
    unobserve();
    root.style.removeProperty("--notes-width");
  };
}

function coverWorkspace(panel: HTMLElement) {
  const root = panel.ownerDocument.documentElement;
  root.setAttribute("data-notes-overlay", "");
  return () => root.removeAttribute("data-notes-overlay");
}

function expandWorkspace(panel: HTMLElement) {
  const doc = panel.ownerDocument;
  doc.documentElement.setAttribute("data-notes-overlay", "expanded");
  // Clicking blank space or dismissing a folder form can leave focus on the
  // document. Handle Escape before it reaches the underlying chat's stop command.
  const onKeyDown = (event: KeyboardEvent) => {
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      event.isComposing ||
      event.keyCode === 229 ||
      doc.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    closeNotes();
  };
  doc.addEventListener("keydown", onKeyDown);
  return () => {
    doc.removeEventListener("keydown", onKeyDown);
    doc.documentElement.removeAttribute("data-notes-overlay");
  };
}

export function NotesHost() {
  const open = useNotebook((s) => s.page !== "closed");
  const now = localMinute(new Date(useNowMinute() + ":00Z"));
  const gt = useGT();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Open the local IndexedDB after mounting the authenticated shell.
  useEffect(() => {
    loadNotes();
  }, []);
  const notes = useNotebook((s) => s.notes);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Deliver reminders to the OS on clock ticks, including after sleep.
  useEffect(() => {
    if (useNotebook.getState().notes !== notes) return;
    for (const note of notes) {
      const due = note.tasks.filter(
        (t) => t.text && !t.done && t.due && t.due <= now && !t.notified,
      );
      if (!due.length) continue;
      changeNote(note.id, (n) => ({
        ...n,
        tasks: n.tasks.map((t) => (due.includes(t) ? { ...t, notified: true } : t)),
      }));
      for (const task of due) {
        const title = gt`Task reminder`;
        toastManager.add({
          title,
          description: task.text,
          actionProps: { children: gt`Open note`, onClick: () => showNote(note.id, task.line) },
        });
        if (
          typeof Notification !== "undefined" &&
          Notification.permission === "granted" &&
          !document.hasFocus()
        ) {
          try {
            const notification = new Notification(title, { body: task.text, tag: task.id });
            notification.onclick = () => {
              window.focus();
              showNote(note.id, task.line);
            };
          } catch {
            // Some webviews expose notification permission but only support service worker delivery.
          }
        }
      }
    }
  }, [notes, now, gt]);
  return open ? <NotesPanel now={now} /> : null;
}

const emptyFolders: string[] = [];
const paths = Schema.Array(Schema.String);
function NotesPanel({ now }: { now: string }) {
  const gt = useGT();
  const { notes, selected, page, capture, expanded, ready, pending, error, fileError, folder } =
    useNotebook();
  const [saved, saveFolders] = useLocalStorage("notes.folders", emptyFolders, paths);
  const folders = noteFolders(saved, notes);
  const links = useNoteLinks();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [width, saveWidth] = useLocalStorage("notes.width", 400, Schema.Number);
  const wide = useMediaQuery("md");
  const desktop = useMediaQuery("lg");
  const split = expanded && wide;
  const current = notes.find((n) => n.id === selected);
  const editing = current && (page === "editor" || split);
  const title = (note: Note) => titleOf(note, gt`Untitled note`);
  const list = () => useNotebook.setState({ page: "list" });
  const props = { now, links, quote: setQuote };
  const { ref: resizeRef, ...resize } = useResizeDrag<HTMLButtonElement>((event) => {
    const panel = event.currentTarget.parentElement!;
    return {
      width: panel.offsetWidth,
      edge: "left",
      bounds: { min: 320, max: Math.floor(window.innerWidth * 0.58) },
      resize: (value) => {
        panel.style.width = value + "px";
        return value;
      },
      finish: saveWidth,
    };
  });
  function newNote(path: string) {
    if (!ready) return;
    showNote(createNote(path).id);
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Consume the one-shot shortcut or selection after the storage bridge opens.
  useEffect(() => {
    if (!ready || !capture || useNotebook.getState().capture !== capture) return;
    showNote(
      createNote(
        folder,
        capture.fromThread && capture.text ? links.source : undefined,
        capture.text,
      ).id,
    );
  }, [ready, capture, folder, links.source]);
  const filters = new Map<Filter, string>([
    ["all", gt`Open tasks`],
    ["today", gt`Today`],
    ["inbox", gt`Unscheduled`],
    ["planned", gt`Planned`],
    ["agent", gt`With agent`],
    ["done", gt`Completed`],
  ]);
  const tasks =
    page === "todos"
      ? notes
          .flatMap((n) =>
            n.tasks
              .filter(
                (t) =>
                  t.text &&
                  (filter !== "agent" || !t.agent?.remote || links.enabled) &&
                  inFilter(t, filter, now.slice(0, 10)),
              )
              .map((task) => ({ note: n, task })),
          )
          .sort((a, b) => (a.task.due || "z").localeCompare(b.task.due || "z"))
      : [];
  return (
    <aside
      ref={expanded ? expandWorkspace : desktop ? reserveNotesWidth : coverWorkspace}
      data-notes-panel=""
      aria-label={gt`Notes and tasks`}
      className={
        "flex h-dvh shrink-0 flex-col border-l border-border/65 bg-background text-foreground " +
        (expanded
          ? "fixed inset-0 z-30"
          : "relative max-w-[clamp(20rem,calc(100vw-var(--sidebar-width)-22rem),58vw)] group-data-[sidebar-state=collapsed]/sidebar-wrapper:max-w-[58vw] max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-30 max-lg:max-w-full max-lg:shadow-xl")
      }
      style={expanded ? undefined : { width: Math.max(320, width) }}
      onKeyDown={(e) => {
        if (
          !expanded &&
          e.key === "Escape" &&
          !e.nativeEvent.isComposing &&
          !quote &&
          !e.defaultPrevented
        ) {
          e.preventDefault();
          e.stopPropagation();
          closeNotes();
        }
      }}
    >
      {!expanded && (
        <button
          type="button"
          ref={resizeRef}
          aria-label={gt`Resize notes`}
          className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none hover:bg-primary/20 focus-visible:bg-primary/30 max-lg:hidden"
          onPointerDown={resize.onPointerDown}
          onPointerMove={resize.onPointerMove}
          onPointerUp={resize.onPointerUp}
          onPointerCancel={resize.onPointerCancel}
          onLostPointerCapture={resize.onLostPointerCapture}
          onDoubleClick={() => saveWidth(400)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              saveWidth(
                Math.max(
                  320,
                  Math.min(
                    window.innerWidth * 0.58,
                    e.currentTarget.parentElement!.offsetWidth + (e.key === "ArrowLeft" ? 32 : -32),
                  ),
                ),
              );
            }
          }}
        />
      )}
      <header
        className={
          "drag-region flex min-h-13 shrink-0 items-center gap-1 border-b border-border/55 px-3 max-sm:mt-6 " +
          (expanded ? "sm:pl-22" : "")
        }
      >
        <div className="flex items-center gap-0.5 rounded-lg bg-muted/70 p-0.5">
          <Button
            aria-pressed={page !== "todos"}
            variant={page === "todos" ? "ghost-muted" : "secondary"}
            size="compact"
            onClick={list}
          >
            <NotebookPenIcon />
            {gt`Notes`}
          </Button>
          <Button
            aria-pressed={page === "todos"}
            variant={page === "todos" ? "secondary" : "ghost-muted"}
            size="compact"
            onClick={() => useNotebook.setState({ page: "todos" })}
          >
            <ListChecksIcon />
            {gt`Tasks`}
          </Button>
        </div>
        <div className="ml-auto flex items-center gap-0.5">
          <Button
            size="icon-sm"
            variant="ghost-muted"
            disabled={!ready}
            aria-label={gt`New note`}
            title={gt`New note`}
            onClick={() => newNote(folder)}
          >
            <PlusIcon />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={expanded ? gt`Collapse` : gt`Expand`}
            title={expanded ? gt`Collapse` : gt`Expand`}
            onClick={() =>
              useNotebook.setState({
                expanded: !expanded,
                ...(expanded && current && page === "list" ? { page: "editor" as const } : {}),
              })
            }
          >
            {expanded ? <Minimize2Icon /> : <Maximize2Icon />}
          </Button>
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt`Close`}
            title={gt`Close`}
            onClick={closeNotes}
          >
            <XIcon />
          </Button>
        </div>
      </header>
      {error && (
        <div role="alert" className="p-3 text-sm text-destructive">
          <T>Local save failed. Export your changes before reloading.</T>
        </div>
      )}
      {fileError && (
        <div role="alert" className="p-3 text-sm text-destructive">
          <T>Markdown sync stopped. Check the file and export your edits.</T>
        </div>
      )}
      {!ready ? (
        <div className="p-4 text-sm text-muted-foreground">{gt`Loading…`}</div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {page === "todos" ? (
            <div className="mx-auto flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-5 py-4 sm:max-w-3xl">
              <div className="mb-3 flex items-center justify-between">
                <Choice items={filters} label={gt`Tasks`} value={filter} onChange={setFilter} />
                <span className="text-xs text-muted-foreground tabular-nums">{tasks.length}</span>
              </div>
              {tasks.map(({ note, task }) => (
                <TaskRow
                  key={task.id}
                  {...props}
                  task={task}
                  note={note}
                  parent={[note.folder, title(note)].filter(Boolean).join(" / ")}
                />
              ))}
              {!tasks.length && (
                <div className="flex flex-col items-center gap-3 pt-16 text-center text-sm text-muted-foreground">
                  <ListChecksIcon />
                  {gt`No matching tasks`}
                  <span className="text-xs">{gt`Write Markdown or type - [ ] for a task…`}</span>
                </div>
              )}
            </div>
          ) : (
            <>
              {(split || !editing) && (
                <div
                  className={
                    split
                      ? "flex w-64 shrink-0 flex-col border-r border-border/60 bg-muted/25"
                      : "flex min-w-0 flex-1 flex-col"
                  }
                >
                  <NoteTree
                    folders={folders}
                    saveFolders={saveFolders}
                    titleOf={title}
                    newNote={newNote}
                  />
                </div>
              )}
              {editing && (
                <Editor
                  key={current.id}
                  note={current}
                  folders={folders}
                  back={split ? undefined : list}
                  {...props}
                />
              )}
              {split && !current && (
                <div className="flex flex-1 flex-col items-center justify-center gap-4 text-sm text-muted-foreground">
                  <NotebookPenIcon className="size-7 opacity-50" />
                  <T>Keep ideas and tasks together on this device.</T>
                  <Button variant="outline" size="sm" onClick={() => newNote(folder)}>
                    <PlusIcon />
                    {gt`New note`}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {pending > 0 && <span role="status" className="sr-only">{gt`Saving…`}</span>}
      {quote && <QuotePicker quote={quote} links={links} close={() => setQuote(null)} />}
    </aside>
  );
}

function exportNote(note: Note, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([markdown(note)], { type: "text/markdown" }));
  link.download = name.replace(/[^\p{L}\p{N} _.-]/gu, "_").slice(0, 80) + ".md";
  link.click();
  URL.revokeObjectURL(link.href);
}

function Editor({
  note,
  folders,
  back,
  links,
  quote,
}: RowProps & { note: Note; folders: string[]; back: (() => void) | undefined }) {
  const gt = useGT();
  const [source, setSource] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const text = [note.title, note.body].filter(Boolean).join("\n\n");
  const title = titleOf(note, gt`Untitled note`);
  const patch = (fields: Partial<Note>) => changeNote(note.id, (n) => ({ ...n, ...fields }));
  const sources = note.sources ?? (note.source ? [note.source] : []);
  function link(value: Source) {
    if (!sources.some((s) => scopedThreadKey(s.ref) === scopedThreadKey(value.ref)))
      patch({ sources: [...sources, value] });
  }
  const items = new Map([["", gt`Inbox`], ...folders.map((path) => [path, path] as const)]);
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex min-w-0 items-center gap-1 px-3 py-2">
        {back && (
          <Button size="icon-sm" variant="ghost-muted" aria-label={gt`Back`} onClick={back}>
            <ChevronLeftIcon />
          </Button>
        )}
        <div className="mr-auto flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <Choice
            items={items}
            label={gt`Folder`}
            value={note.folder ?? ""}
            onChange={(folder) => {
              patch({ folder });
              useNotebook.setState({ folder });
            }}
          />
          <Progress note={note} />
        </div>
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label={gt`Add to chat`}
          title={gt`Add to chat`}
          disabled={!text.trim()}
          onClick={() => quote({ text, linked: link })}
        >
          <MessageSquarePlusIcon />
        </Button>
        <Menu>
          <MenuTrigger
            render={<Button size="icon-sm" variant="ghost-muted" aria-label={gt`More options`} />}
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={() => quote({ linkOnly: true, text: "", linked: link })}>
              <LinkIcon />
              {gt`Link thread`}
            </MenuItem>
            <MenuItem onClick={() => patch({ pinned: !note.pinned })}>
              <PinIcon />
              {note.pinned ? gt`Unpin` : gt`Pin`}
            </MenuItem>
            <MenuItem onClick={() => setSource(!source)}>
              <CodeIcon />
              {source ? gt`Live preview` : gt`Markdown source`}
            </MenuItem>
            <MenuSeparator />
            {window.desktopBridge?.noteFile && (
              <MenuItem
                onClick={async () => {
                  const result = await window.desktopBridge?.noteFile?.({
                    op: "reveal",
                    path: notePath(note),
                  });
                  if (result?.type !== "ok")
                    toastManager.add({ type: "error", title: gt`An error occurred.` });
                }}
              >
                <FolderOpenIcon />
                {gt`Show in folder`}
              </MenuItem>
            )}
            <MenuItem onClick={() => exportNote(note, title)}>
              <DownloadIcon />
              {gt`Export Markdown`}
            </MenuItem>
            <MenuItem onClick={() => setDeleting(true)}>
              <Trash2Icon />
              {gt`Delete note`}
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
      {deleting && (
        <div className="flex items-center gap-2 px-4 pb-2 text-sm">
          <T>Delete note and tasks?</T>
          <Button
            size="compact"
            variant="outline"
            onClick={() => setDeleting(false)}
          >{gt`Cancel`}</Button>
          <Button
            size="compact"
            variant="destructive"
            onClick={() => deleteNote(note.id)}
          >{gt`Delete`}</Button>
        </div>
      )}
      <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-6 pt-3 pb-20">
          <input
            aria-label={gt`Note title`}
            className="mb-4 w-full bg-transparent text-2xl font-semibold tracking-tight outline-none placeholder:text-muted-foreground/65"
            placeholder={gt`Untitled note`}
            value={note.title}
            onChange={(e) => patch({ title: e.target.value })}
          />
          {sources
            .filter((s) => !s.remote || links.enabled)
            .map((s) => (
              <div key={scopedThreadKey(s.ref)} className="mb-2 flex min-w-0 items-center gap-1">
                <ThreadLink source={s} links={links} />
                <Button
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={gt`Unlink thread`}
                  onClick={() => patch({ sources: sources.filter((other) => other !== s) })}
                >
                  <XIcon />
                </Button>
              </div>
            ))}
          <NoteMarkdown note={note} source={source} />
        </div>
      </div>
    </div>
  );
}
