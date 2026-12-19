import { useState, type DragEvent } from "react";
import { useGT, T } from "gt-react";
import {
  ChevronRightIcon,
  ClockIcon,
  EllipsisIcon,
  FileTextIcon,
  FolderIcon,
  FolderPlusIcon,
  InboxIcon,
  PinIcon,
  PlusIcon,
} from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Menu, MenuTrigger, MenuItem, MenuPopup } from "../ui/menu";
import { folderChange, leaf, parentOf } from "./folders";
import type { Note } from "./model";
import { changeNote, showNote, useNotebook } from "./store";

const noteType = "application/x-t3-note";
const folderType = "application/x-t3-note-folder";
const row =
  "flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground aria-current:bg-accent aria-current:text-foreground";
export function NoteTree({
  folders,
  saveFolders,
  newNote,
  titleOf,
}: {
  folders: string[];
  saveFolders: (paths: string[]) => void;
  newNote: (folder: string) => void;
  titleOf: (note: Note) => string;
}) {
  const gt = useGT();
  const { folder, selected, notes } = useNotebook();
  const [query, search] = useState("");
  const [filter, setFilter] = useState<"recent" | "pinned" | null>(null);
  const [closed, collapse] = useState<string[]>([]);
  const [over, highlight] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ from: string; parent: string; name: string } | null>(null);
  const [invalid, showError] = useState(false);
  const sorted = [...notes].sort((a, b) => b.updated - a.updated);
  const matches = query.trim()
    ? sorted.filter((n) =>
        [n.title, n.body, n.folder].join("\n").toLowerCase().includes(query.trim().toLowerCase()),
      )
    : filter === "pinned"
      ? sorted.filter((n) => n.pinned)
      : filter
        ? sorted
        : null;
  function select(path: string) {
    setFilter(null);
    search("");
    useNotebook.setState({ folder: path });
  }
  function open(path: string) {
    collapse((list) => list.filter((p) => p !== path));
  }
  function move(from: string, parent: string, name: string) {
    const change = folderChange(folders, from, parent, name);
    if (!change) {
      showError(true);
      return;
    }
    saveFolders(change.next);
    for (const note of notes) {
      const path = note.folder ?? "";
      if (change.move(path) !== path)
        changeNote(note.id, (n) => ({ ...n, folder: change.move(path) }));
    }
    select(change.to);
    open(parent);
    open(change.to);
    setEdit(null);
  }
  function drop(path: string) {
    return {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer.types.some((t) => t === noteType || t === folderType)) return;
        e.preventDefault();
        highlight(path);
      },
      onDragLeave: () => highlight(null),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        highlight(null);
        const id = e.dataTransfer.getData(noteType);
        const from = e.dataTransfer.getData(folderType);
        if (id) {
          changeNote(id, (n) => ({ ...n, folder: path }));
          select(path);
          open(path);
        } else if (from && parentOf(from) !== path) move(from, path, leaf(from));
      },
    };
  }
  function renderNote(note: Note) {
    const title = titleOf(note);
    return (
      <button
        key={note.id}
        type="button"
        draggable
        onDragStart={(e) => e.dataTransfer.setData(noteType, note.id)}
        onClick={() => showNote(note.id)}
        className={row}
        aria-current={note.id === selected}
      >
        <FileTextIcon className="size-3.5 shrink-0 opacity-65" />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {note.pinned && <PinIcon className="size-3 shrink-0" />}
      </button>
    );
  }
  function editFolder(parent: string, from = "") {
    showError(false);
    setEdit({ parent, from, name: leaf(from) });
  }
  function tree(path: string) {
    const inbox = !path;
    const children = folders.filter((p) => parentOf(p) === path);
    const items = sorted.filter((n) => (n.folder ?? "") === path);
    const expanded = !closed.includes(path) && !matches;
    const name = inbox ? gt`Inbox` : leaf(path);
    return (
      <div key={path}>
        <div
          className={
            "group/folder flex items-center rounded-md " +
            (over === path
              ? "bg-primary/15"
              : folder === path && !matches
                ? "bg-muted/75"
                : "hover:bg-muted/50")
          }
          {...drop(path)}
        >
          <button
            type="button"
            className={row + " flex-1 gap-1.5 font-medium"}
            aria-expanded={expanded}
            draggable={!inbox}
            onDragStart={(e) => e.dataTransfer.setData(folderType, path)}
            onClick={() => {
              select(path);
              if (expanded) collapse([...closed, path]);
              else open(path);
            }}
          >
            <ChevronRightIcon className={"size-3 shrink-0 " + (expanded ? "rotate-90" : "")} />
            {inbox ? (
              <InboxIcon className="size-4 shrink-0" />
            ) : (
              <FolderIcon className="size-4 shrink-0" />
            )}
            <span className="truncate">{name}</span>
          </button>
          <div className="flex items-center pr-1 pointer-fine:opacity-0 group-hover/folder:opacity-100 focus-within:opacity-100 has-[button[data-popup-open]]:opacity-100">
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`New note` + " · " + name}
              title={gt`New note`}
              onClick={() => {
                select(path);
                open(path);
                newNote(path);
              }}
            >
              <PlusIcon />
            </Button>
            {!inbox && (
              <Menu>
                <MenuTrigger
                  render={
                    <Button
                      size="icon-xs"
                      variant="ghost-muted"
                      aria-label={gt`More options` + " · " + name}
                    />
                  }
                >
                  <EllipsisIcon />
                </MenuTrigger>
                <MenuPopup align="end">
                  <MenuItem onClick={() => editFolder(path)}>{gt`New folder`}</MenuItem>
                  <MenuItem onClick={() => editFolder(parentOf(path), path)}>{gt`Rename`}</MenuItem>
                  <MenuItem
                    disabled={!!children.length || !!items.length}
                    onClick={() => {
                      saveFolders(folders.filter((f) => f !== path));
                      select(parentOf(path));
                    }}
                  >{gt`Delete`}</MenuItem>
                </MenuPopup>
              </Menu>
            )}
          </div>
        </div>
        {expanded && (
          <div className="ml-3 space-y-0.5 border-l border-border/45 pl-1.5">
            {!inbox && children.map(tree)}
            {items.map(renderNote)}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex items-center gap-1 px-3 pt-3 pb-2">
        <Input
          type="search"
          size="sm"
          aria-label={gt`Search notes`}
          placeholder={gt`Search notes`}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label={gt`New folder`}
          title={gt`New folder`}
          onClick={() => editFolder("")}
        >
          <FolderPlusIcon />
        </Button>
      </div>
      {edit && (
        <form
          className="mx-3 mb-2 space-y-2 rounded-lg border bg-background p-2"
          onSubmit={(e) => {
            e.preventDefault();
            move(edit.from, edit.parent, edit.name);
          }}
        >
          {edit.parent && <p className="truncate text-xs text-muted-foreground">{edit.parent} /</p>}
          <Input
            size="sm"
            autoFocus
            aria-label={gt`Folder name`}
            placeholder={gt`Folder name`}
            value={edit.name}
            onChange={(e) => {
              setEdit({ ...edit, name: e.target.value });
              showError(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setEdit(null);
              }
            }}
          />
          {invalid && (
            <div role="alert" className="text-xs text-destructive">
              <T>Choose a different folder name.</T>
            </div>
          )}
          <div className="flex justify-end gap-1">
            <Button
              type="button"
              variant="ghost-muted"
              size="compact"
              onClick={() => setEdit(null)}
            >{gt`Cancel`}</Button>
            <Button type="submit" size="compact" disabled={!edit.name.trim()}>{gt`Save`}</Button>
          </div>
        </form>
      )}
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-8">
        <div className="mb-2 flex gap-1">
          {(["recent", "pinned"] as const).map((key) => (
            <Button
              key={key}
              size="compact"
              variant={filter === key ? "secondary" : "ghost-muted"}
              onClick={() => {
                search("");
                setFilter(filter === key ? null : key);
              }}
            >
              {key === "recent" ? <ClockIcon /> : <PinIcon />}
              {key === "recent" ? gt`Recent` : gt`Pinned`}
            </Button>
          ))}
        </div>
        {matches && (
          <div className="mb-2 border-b border-border/50 pb-2">
            {matches.length ? (
              matches.map(renderNote)
            ) : (
              <p className="px-2 py-4 text-xs text-muted-foreground">
                <T>No matching notes</T>
              </p>
            )}
          </div>
        )}
        {tree("")}
        {folders.filter((p) => !parentOf(p)).map(tree)}
        {!matches && !notes.length && !folders.length && (
          <p className="px-5 pt-6 text-center text-xs leading-relaxed text-muted-foreground">
            <T>Keep ideas and tasks together on this device.</T>
          </p>
        )}
      </div>
    </div>
  );
}
