import { T, useGT } from "gt-react";
import {
  ChevronRightIcon,
  FolderIcon,
  FolderPlusIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { matchesSidebarProject, type SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { updateClientSettings } from "../../hooks/useSettings";
import { randomUUID, cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuTrigger } from "../ui/menu";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import {
  assignProject,
  directoryPath,
  removeDirectory,
  type ProjectDirectory,
  useProjectDirectories,
} from "./projectDirectories";

type SourceIcon = (group: SidebarProjectSnapshot) => ReactNode;

export function DirectoryRow({
  directory,
  depth,
  sources,
  parent,
  onToggle,
}: {
  directory: ProjectDirectory;
  depth: number;
  sources?: {
    groups: readonly SidebarProjectSnapshot[];
    sourceIcon: SourceIcon;
    onNewThread: (group: SidebarProjectSnapshot) => void;
    count: number;
  };
  parent: string;
  onToggle: () => void;
}) {
  const gt = useGT();
  const rowId = "dir:" + directory.id;
  return (
    <li
      className="group/directory relative mt-3 list-none first:mt-0"
      style={{ marginInlineStart: Math.min(depth, 5) * 12 }}
    >
      <button
        type="button"
        data-sidebar-row={rowId}
        data-sidebar-parent={parent ? "dir:" + parent : undefined}
        aria-expanded={!directory.collapsed}
        onClick={onToggle}
        className={cn(
          "flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-md px-(--sidebar-row-content-inset) text-sm font-semibold text-sidebar-foreground outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          sources && "pe-9",
        )}
      >
        <ChevronRightIcon
          className={cn("size-3 shrink-0 text-icon-muted", !directory.collapsed && "rotate-90")}
        />
        <FolderIcon className="size-4 shrink-0 text-icon-muted" />
        <span className="truncate">{directory.name}</span>
        {sources?.count ? (
          <span className="ms-auto text-2xs font-normal text-sidebar-muted-foreground tabular-nums">
            {sources.count}
          </span>
        ) : null}
      </button>
      {sources && sources.groups.length > 0 && (
        <Menu>
          <span className="absolute inset-y-0 end-1.5 flex items-center opacity-0 group-hover/directory:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
            <MenuTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  data-sidebar-action-for={rowId}
                  aria-label={gt`New thread in ${{ project: directory.name }}`}
                />
              }
            >
              <PlusIcon />
            </MenuTrigger>
          </span>
          <MenuPopup align="end">
            {sources.groups.map((group) => (
              <MenuItem key={group.projectKey} onClick={() => sources.onNewThread(group)}>
                {sources.sourceIcon(group)}
                <MenuItemLabel>{group.displayName}</MenuItemLabel>
              </MenuItem>
            ))}
          </MenuPopup>
        </Menu>
      )}
    </li>
  );
}

export function ProjectDirectoryDialog({
  resolveProjectKey,
  sourceIcon,
  groups,
  onClose,
  onDone,
}: {
  resolveProjectKey: ((key: string) => string) | undefined;
  sourceIcon: SourceIcon;
  groups: readonly SidebarProjectSnapshot[];
  onClose: () => void;
  onDone: () => void;
}) {
  const gt = useGT();
  const [saved, save] = useProjectDirectories(resolveProjectKey);
  const [dirs, setDirs] = useState(saved);
  const [query, setQuery] = useState("");
  const [editing, edit] = useState("");
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const paths = dirs.map((dir) => ({ dir, path: directoryPath(dirs, dir) }));
  const duplicate = dirs.some(
    (d) =>
      d.parent === parent && d.id !== editing && d.name.toLowerCase() === name.trim().toLowerCase(),
  );
  const options = (except: string) => (
    <>
      <option value="">{gt`Top level`}</option>
      {paths
        .filter((entry) => !entry.path.some((d) => d.id === except))
        .map(({ dir, path }) => (
          <option key={dir.id} value={dir.id}>
            {path.map((d) => d.name).join(" / ")}
          </option>
        ))}
    </>
  );
  const selectStyle =
    "h-8 w-40 shrink-0 cursor-pointer truncate rounded-md border bg-background px-2 text-xs";
  function reset() {
    edit("");
    setName("");
    setParent("");
  }
  function applyName() {
    if (!name.trim() || duplicate) return;
    setDirs(
      editing
        ? dirs.map((d) => (d.id === editing ? { ...d, name: name.trim(), parent } : d))
        : [
            ...dirs,
            { id: randomUUID(), name: name.trim(), parent, collapsed: false, projects: [] },
          ],
    );
    reset();
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <T>Organize projects</T>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              <T>Folders group projects in this sidebar only. Files stay in place.</T>
            </p>
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                applyName();
              }}
            >
              <Input
                autoFocus
                maxLength={64}
                aria-label={gt`Folder name`}
                placeholder={gt`Folder name`}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <select
                className={selectStyle}
                aria-label={gt`Parent folder`}
                value={parent}
                onChange={(e) => setParent(e.target.value)}
              >
                {options(editing)}
              </select>
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={!name.trim() || duplicate}
              >
                {editing ? (
                  gt`Save`
                ) : (
                  <>
                    <FolderPlusIcon />
                    <T>Create</T>
                  </>
                )}
              </Button>
            </form>
            {duplicate && (
              <p className="text-xs text-destructive">
                <T>This name is already in use.</T>
              </p>
            )}
            {dirs.length > 0 && (
              <div className="max-h-40 overflow-y-auto">
                {paths.map(({ dir, path }) => (
                  <div
                    key={dir.id}
                    className="flex items-center gap-2 rounded-md px-1 py-0.5 text-sm hover:bg-muted"
                  >
                    <FolderIcon className="size-4 shrink-0 text-icon-muted" />
                    <span className="flex-1 truncate">{path.map((d) => d.name).join(" / ")}</span>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                      <Checkbox
                        aria-label={gt`Show threads together` + " · " + dir.name}
                        checked={dir.combined ?? false}
                        onCheckedChange={(combined) =>
                          setDirs(dirs.map((d) => (d.id === dir.id ? { ...d, combined } : d)))
                        }
                      />
                      <T>Show threads together</T>
                    </label>
                    <Button
                      variant="ghost-muted"
                      size="icon-xs"
                      aria-label={gt`Rename` + " " + dir.name}
                      onClick={() => {
                        edit(dir.id);
                        setName(dir.name);
                        setParent(dir.parent);
                      }}
                    >
                      <PencilIcon />
                    </Button>
                    <Button
                      variant="ghost-muted"
                      size="icon-xs"
                      aria-label={gt`Remove folder` + " " + dir.name}
                      onClick={() => {
                        reset();
                        setDirs(removeDirectory(dirs, dir));
                      }}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <Input
              type="search"
              placeholder={gt`Search projects`}
              aria-label={gt`Search projects`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="max-h-56 space-y-1 overflow-y-auto">
              {groups
                .filter((group) =>
                  matchesSidebarProject(group, (text) =>
                    text.toLowerCase().includes(query.trim().toLowerCase()),
                  ),
                )
                .map((g) => (
                  <label
                    key={g.projectKey}
                    className="flex items-center justify-between gap-2 py-0.5 text-sm"
                  >
                    {sourceIcon(g)}
                    <span className="min-w-0 flex-1 truncate">{g.displayName}</span>
                    <select
                      className={selectStyle}
                      value={dirs.find((d) => d.projects.includes(g.projectKey))?.id ?? ""}
                      onChange={(e) => setDirs(assignProject(dirs, g.projectKey, e.target.value))}
                    >
                      {options("")}
                    </select>
                  </label>
                ))}
            </div>
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button
            disabled={!!name.trim()}
            onClick={() => {
              save(dirs);
              void updateClientSettings({ boringSidebarEnabled: true });
              onDone();
            }}
          >
            <T>Done</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
