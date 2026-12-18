import { useEffect, useState } from "react";
import { T, useGT } from "gt-react";
import {
  FileTextIcon,
  HardDriveIcon,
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
import { useNowMinute } from "../../hooks/useNowMinute";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { toastManager } from "../ui/toast";
import { Choice, QuickTask, TaskRow, type RowProps } from "./TaskRow";
import { type Note, type Filter, appendTask, editBody, inFilter, localMinute } from "./model";
import { changeNote, createNote, deleteNote, loadNotes, showNote, useNotebook } from "./store";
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

function close() {
  useNotebook.setState({ page: "closed", capture: null });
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
          actionProps: { children: gt`Open note`, onClick: () => showNote(note.id) },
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
              showNote(note.id);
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

function NotesPanel({ now }: { now: string }) {
  const gt = useGT();
  const { notes, selected, page, capture, expanded, ready, pending, error } = useNotebook();
  const links = useNoteLinks();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("*");
  const [filter, setFilter] = useState<Filter>("all");
  const today = now.slice(0, 10);
  const projects = new Map<string, string>([
    ["", gt`Personal`],
    ...links.projects.map((p) => [links.projectKey(p), p.title] as const),
  ]);
  for (const n of notes)
    if (!projects.has(n.project)) projects.set(n.project, n.projectName || gt`Unavailable`);
  const project = scope === "*" ? links.project : scope;
  const current = notes.find((n) => n.id === selected);
  const editing = page === "editor" && current;
  const matches = (editing ? [] : notes)
    .filter(
      (n) =>
        (scope === "*" || n.project === scope) &&
        (n.title + "\n" + n.body).toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated);
  const tasks = matches
    .flatMap((n) =>
      n.tasks
        .filter(
          (t) =>
            t.text &&
            (filter !== "agent" || !t.agent?.remote || links.enabled) &&
            inFilter(t, filter, today),
        )
        .map((t) => ({ note: n, task: t })),
    )
    .sort((a, b) => (a.task.due || "z").localeCompare(b.task.due || "z"));
  const filters = new Map<Filter, string>([
    ["all", gt`Open tasks`],
    ["today", gt`Today`],
    ["inbox", gt`Unscheduled`],
    ["planned", gt`Planned`],
    ["agent", gt`With agent`],
    ["done", gt`Completed`],
  ]);
  const props = { now, links, quote: setQuote };
  const untitled = gt`Untitled note`;
  function newNote() {
    const note = createNote(
      project,
      project === links.project ? links.source : undefined,
      "",
      projects.get(project),
    );
    showNote(note.id);
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Consume a one-shot external shortcut or terminal selection after IndexedDB opens.
  useEffect(() => {
    if (!ready || capture === null || useNotebook.getState().capture === null) return;
    const note = createNote(links.project, links.source, capture, links.projectName);
    showNote(note.id);
  }, [ready, capture, links.project, links.source, links.projectName]);
  const list = () => useNotebook.setState({ page: "list", selected: null });
  return (
    <aside
      aria-label={gt`Notes and tasks`}
      data-notes-panel=""
      className={
        "no-drag flex h-dvh max-w-full shrink-0 flex-col overflow-hidden border-l border-border/70 bg-background text-foreground " +
        (expanded
          ? "fixed inset-y-0 right-0 z-30 w-[min(100%,58rem)] shadow-xl"
          : "w-[23rem] max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-30 max-lg:shadow-xl")
      }
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing && !quote && !e.defaultPrevented) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <header className="flex min-h-13 shrink-0 items-center gap-1 border-b border-border/60 bg-muted/20 px-3 max-sm:mt-6">
        <div className="flex min-w-0 items-center gap-0.5 rounded-lg bg-muted/75 p-0.5">
          <Button
            aria-pressed={page !== "todos"}
            variant={page === "todos" ? "ghost-muted" : "secondary"}
            size="compact"
            onClick={list}
          >
            <NotebookPenIcon />
            <T>Notes</T>
          </Button>
          <Button
            aria-pressed={page === "todos"}
            variant={page === "todos" ? "secondary" : "ghost-muted"}
            size="compact"
            onClick={() => useNotebook.setState({ page: "todos" })}
          >
            <ListChecksIcon />
            <T>Tasks</T>
          </Button>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={!ready}
            aria-label={gt`New note`}
            title={gt`New note`}
            onClick={newNote}
          >
            <PlusIcon />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={expanded ? gt`Collapse` : gt`Expand`}
            onClick={() => useNotebook.setState({ expanded: !expanded })}
          >
            {expanded ? <Minimize2Icon /> : <Maximize2Icon />}
          </Button>
          <Button size="icon-sm" variant="ghost-muted" aria-label={gt`Close`} onClick={close}>
            <XIcon />
          </Button>
        </div>
      </header>
      {error && (
        <div className="p-3 text-sm text-destructive" role="alert">
          <T>Local save failed. Export your changes before reloading.</T>
        </div>
      )}
      {ready &&
        (editing ? (
          <Editor key={current.id} note={current} projects={projects} back={list} {...props} />
        ) : (
          <>
            <div className="space-y-2 px-4 pt-4 pb-2">
              <Input
                type="search"
                size="sm"
                aria-label={gt`Search notes`}
                placeholder={gt`Search notes`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="flex items-center justify-between gap-1">
                <div className="flex min-w-0">
                  <Choice
                    label={gt`Project`}
                    items={new Map([["*", gt`All projects`], ...projects])}
                    value={scope}
                    onChange={setScope}
                  />
                </div>
                {page === "todos" && (
                  <Choice
                    label={gt`Filter tasks`}
                    items={filters}
                    value={filter}
                    onChange={setFilter}
                  />
                )}
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4">
              {page === "todos"
                ? tasks.map(({ note, task }) => (
                    <TaskRow
                      {...props}
                      key={task.id}
                      note={note}
                      task={task}
                      parent={projects.get(note.project) + " · " + titleOf(note, untitled)}
                    />
                  ))
                : matches.map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      className="group flex w-full items-start gap-3 rounded-lg px-2 py-3 text-left transition-colors hover:bg-muted/60"
                      onClick={() => showNote(note.id)}
                    >
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground group-hover:bg-background">
                        {note.pinned ? (
                          <PinIcon className="size-4 text-primary" />
                        ) : (
                          <FileTextIcon className="size-4" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium">
                            {titleOf(note, untitled)}
                          </span>
                          <Progress note={note} />
                        </span>
                        {note.title && note.body.trim() && (
                          <span className="mt-0.5 block truncate text-sm text-secondary-label">
                            {note.body
                              .split("\n")
                              .find((l) => l.trim() && !l.startsWith("```"))
                              ?.replace(/^(- \[[ xX]\] |#+ )/u, "")}
                          </span>
                        )}
                        <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                          <span className="truncate">{projects.get(note.project)}</span>
                          <span className="ml-auto shrink-0">
                            {new Date(note.updated).toLocaleDateString()}
                          </span>
                        </span>
                      </span>
                    </button>
                  ))}
              {(page === "todos" ? tasks : matches).length === 0 && (
                <div className="flex flex-col items-center gap-3 pt-16 text-center text-sm text-muted-foreground">
                  {page === "todos" ? (
                    <>
                      <ListChecksIcon />
                      <T>No matching tasks</T>
                    </>
                  ) : (
                    <>
                      <NotebookPenIcon />
                      {notes.length > 0 ? (
                        <T>No matching notes</T>
                      ) : (
                        <T>Keep ideas and tasks together on this device.</T>
                      )}
                      <Button variant="outline" size="sm" onClick={newNote}>
                        <PlusIcon />
                        <T>New note</T>
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>
            <div className="px-4 pb-3">
              {page === "todos" && (
                <QuickTask
                  today={filter === "today"}
                  add={(text) => {
                    const inbox =
                      notes.find((n) => n.project === project && n.inbox) ??
                      createNote(project, undefined, "", projects.get(project));
                    const next = appendTask(
                      inbox,
                      text,
                      filter === "today" ? today + "T23:59" : "",
                    );
                    if (!next) return false;
                    changeNote(inbox.id, () => ({
                      ...next,
                      inbox: true,
                      title: inbox.title || gt`Tasks`,
                    }));
                    if (filter !== "today" && filter !== "inbox") setFilter("all");
                    setQuery("");
                    return true;
                  }}
                />
              )}
            </div>
          </>
        ))}
      {!error && (
        <div className="flex items-center gap-1.5 border-t border-border/50 bg-muted/20 px-4 py-2 text-xs text-muted-foreground">
          <HardDriveIcon className="size-3.5" />
          {!ready ? gt`Loading…` : pending ? gt`Saving…` : gt`On this device`}
        </div>
      )}
      {quote && <QuotePicker quote={quote} links={links} close={() => setQuote(null)} />}
    </aside>
  );
}

function exportNote(note: Note, name: string) {
  const link = document.createElement("a");
  const text = (note.title ? "# " + note.title + "\n\n" : "") + note.body;
  link.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  link.download = name.replace(/[^\p{L}\p{N} _.-]/gu, "_").slice(0, 80) + ".md";
  link.click();
  URL.revokeObjectURL(link.href);
}

function Editor({
  note,
  projects,
  back,
  ...props
}: RowProps & { note: Note; projects: Map<string, string>; back: () => void }) {
  const gt = useGT();
  const [preview, setPreview] = useState(() => note.tasks.length > 0);
  const [deleting, setDeleting] = useState(false);
  const title = titleOf(note, gt`Untitled note`);
  const patch = (fields: Partial<Note>) => changeNote(note.id, (n) => ({ ...n, ...fields }));
  const taskLines = new Set(note.tasks.map((t) => t.line));
  const prose = note.body
    .split("\n")
    .filter((_, i) => !taskLines.has(i))
    .join("\n")
    .trim();
  const pin = note.pinned ? gt`Unpin` : gt`Pin`;
  const text = [note.title, note.body].filter(Boolean).join("\n\n");
  return (
    <>
      <div className="flex items-center gap-1 px-3 py-2">
        <Button variant="ghost" size="icon-sm" aria-label={gt`Back`} onClick={back}>
          <ChevronLeftIcon />
        </Button>
        <div className="flex min-w-0 flex-1">
          <Choice
            label={gt`Project`}
            items={projects}
            value={note.project}
            onChange={(project) =>
              patch({ project, projectName: projects.get(project) ?? "", inbox: false })
            }
          />
        </div>
        <Button
          variant={note.pinned ? "secondary" : "ghost-muted"}
          size="icon-sm"
          title={pin}
          aria-label={pin}
          onClick={() => patch({ pinned: !note.pinned })}
        >
          <PinIcon />
        </Button>
        <Button
          variant="ghost-muted"
          size="icon-sm"
          aria-label={gt`Export Markdown`}
          title={gt`Export Markdown`}
          onClick={() => exportNote(note, title)}
        >
          <DownloadIcon />
        </Button>
        <Button
          variant="ghost-muted"
          size="icon-sm"
          aria-label={gt`Delete note`}
          title={gt`Delete note`}
          onClick={() => setDeleting(!deleting)}
        >
          <Trash2Icon />
        </Button>
      </div>
      {deleting && (
        <div className="flex items-center gap-2 px-4 pb-2 text-sm">
          <T>Delete note and tasks?</T>
          <Button size="compact" variant="outline" onClick={() => setDeleting(false)}>
            <T>Cancel</T>
          </Button>
          <Button variant="destructive" size="compact" onClick={() => deleteNote(note.id)}>
            <T>Delete</T>
          </Button>
        </div>
      )}
      <div className="mx-auto min-h-0 w-full max-w-2xl flex-1 overflow-y-auto px-5 pt-3 pb-6">
        <input
          aria-label={gt`Note title`}
          className="mb-2 w-full bg-transparent text-xl font-semibold tracking-tight outline-none placeholder:text-muted-foreground"
          placeholder={gt`Untitled note`}
          value={note.title}
          onChange={(e) => patch({ title: e.target.value })}
        />
        {note.source && (
          <div className="mb-5 flex min-w-0">
            <ThreadLink source={note.source} links={props.links} />
          </div>
        )}
        {preview ? (
          <div className="select-text">
            <ChatMarkdown
              text={prose}
              cwd={undefined}
              parseRawHtml={false}
              extensions={{ inert: true }}
            />
          </div>
        ) : (
          <textarea
            aria-label={gt`Note content`}
            className="field-sizing-content min-h-44 w-full resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted-foreground"
            placeholder={gt`Write Markdown or type - [ ] for a task…`}
            value={note.body}
            autoFocus
            onChange={(e) => {
              const value = e.target.value;
              changeNote(note.id, (n) => editBody(n, value));
            }}
          />
        )}
        {preview && (
          <>
            <div className="mt-4 mb-1 flex items-center gap-2 border-t border-border/60 pt-4 text-sm font-medium">
              <ListChecksIcon className="size-4" />
              <T>Tasks</T>
              <span className="ml-auto">
                <Progress note={note} />
              </span>
            </div>
            {note.tasks.map(
              (task) => task.text && <TaskRow key={task.id} note={note} task={task} {...props} />,
            )}
          </>
        )}
        <div className="mt-3">
          <QuickTask
            today={false}
            add={(value) => {
              const updated = appendTask(note, value, "");
              if (!updated) return false;
              changeNote(note.id, () => updated);
              setPreview(true);
              return true;
            }}
          />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border/60 px-4 py-3">
        <Button variant="ghost" size="sm" onClick={() => setPreview(!preview)}>
          {preview ? gt`Edit` : gt`Preview`}
        </Button>
        <Button
          size="sm"
          disabled={!text.trim()}
          onClick={() => props.quote({ project: note.project, text, linked: () => {} })}
        >
          <T>Add to chat</T>
        </Button>
      </div>
    </>
  );
}
