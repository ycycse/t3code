import { T, useGT } from "gt-react";
import { ChevronRightIcon, FolderIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { updateClientSettings } from "../../hooks/useSettings";
import { randomUUID, cn } from "../../lib/utils";
import { Button } from "../ui/button";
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
  projectIndex,
  projectPath,
  removeProject,
  saveProject,
  type SidebarProject,
  useProjectLayout,
} from "./projectDirectories";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { ProjectOptions } from "./ProjectPicker";
import { workspaceOptions } from "./ProjectThreadDialog";

export function DirectoryRow({
  project,
  collapsed,
  count,
  onToggle,
  onNewThread,
  onEdit,
}: {
  project: SidebarProject;
  collapsed: boolean;
  count: number;
  onToggle: () => void;
  onNewThread: () => void;
  onEdit: () => void;
}) {
  const gt = useGT();
  return (
    <li className="group/directory relative list-none">
      <button
        type="button"
        draggable
        data-sidebar-row={project.id}
        data-project-folder={project.id}
        data-sidebar-parent={project.parent || undefined}
        aria-expanded={!collapsed}
        aria-label={project.name}
        onClick={onToggle}
        onContextMenu={(event) => {
          event.preventDefault();
          onEdit();
        }}
        className="flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-md px-(--sidebar-row-content-inset) pe-9 text-xs font-semibold text-sidebar-foreground outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <ChevronRightIcon
          className={cn("size-3 shrink-0 text-icon-muted", !collapsed && "rotate-90")}
        />
        {project.icon ? (
          <span className="max-w-6 truncate">{project.icon}</span>
        ) : (
          <FolderIcon className="size-4 shrink-0 text-icon-muted" />
        )}
        <span className="truncate">{project.name}</span>
        {!!count && (
          <span className="ms-auto text-2xs font-normal text-sidebar-muted-foreground tabular-nums">
            {count}
          </span>
        )}
      </button>
      <span className="absolute inset-y-0 end-1.5 flex items-center opacity-0 group-hover/directory:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
        <Button
          size="icon-xs"
          variant="ghost-muted"
          data-sidebar-action-for={project.id}
          aria-label={gt`New thread in ${{ project: project.name }}`}
          onClick={onNewThread}
        >
          <PlusIcon />
        </Button>
      </span>
    </li>
  );
}

export function ProjectDirectoryDialog({
  groups,
  resolveProjectKey,
  initial,
  onClose,
  onDone,
}: {
  groups: readonly SidebarProjectSnapshot[];
  resolveProjectKey: ((key: string) => string) | undefined;
  initial?: SidebarProject | undefined;
  onClose: () => void;
  onDone: () => void;
}) {
  const gt = useGT();
  const [saved, save] = useProjectLayout(resolveProjectKey);
  const [layout, setLayout] = useState(saved);
  const [editing, setEditing] = useState<SidebarProject | undefined>(initial);
  const [name, setName] = useState(initial?.name ?? "");
  const [icon, setIcon] = useState(initial?.icon ?? "");
  const [preferred, setPreferred] = useState(initial?.preferred ?? "");
  const [parent, setParent] = useState(initial?.parent ?? "");
  const [query, setQuery] = useState("");
  const index = projectIndex(layout, groups);
  const workspaces = workspaceOptions(groups);
  const paths = index.choices.map((p) => ({ p, path: projectPath(index.projects, p.id) }));
  const duplicate = index.projects.some(
    (p) =>
      p.parent === parent &&
      p.id !== editing?.id &&
      p.name.toLowerCase() === name.trim().toLowerCase(),
  );
  function edit(p?: SidebarProject) {
    setEditing(p);
    setName(p?.name ?? "");
    setParent(p?.parent ?? "");
    setIcon(p?.icon ?? "");
    setPreferred(p?.preferred ?? "");
  }
  function applyName() {
    if (!name.trim() || duplicate) return;
    const project = {
      ...editing,
      id: editing?.id ?? "dir:" + randomUUID(),
      name: name.trim(),
      icon: icon.trim(),
      parent,
      preferred,
      sources: editing?.sources ?? [],
    };
    setLayout(saveProject(layout, project));
    edit();
  }
  const selectStyle =
    "h-8 min-w-0 flex-1 cursor-pointer truncate rounded-md border bg-background px-2 text-xs";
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
              <T>
                Drag threads, terminals and projects in the sidebar. Working directories stay
                unchanged.
              </T>
            </p>
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                applyName();
              }}
            >
              <div className="flex items-center gap-2">
                <div className="w-14 shrink-0">
                  <Input
                    aria-label={gt`Icon`}
                    placeholder="◇"
                    maxLength={8}
                    value={icon}
                    onChange={(e) => setIcon(e.target.value)}
                  />
                </div>
                <Input
                  autoFocus
                  maxLength={64}
                  aria-label={gt`Project name`}
                  placeholder={gt`Project name`}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                {editing && (
                  <Button variant="ghost-muted" size="sm" type="button" onClick={() => edit()}>
                    <T>Cancel</T>
                  </Button>
                )}
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  disabled={!name.trim() || duplicate}
                >
                  {editing ? gt`Save` : gt`Create`}
                </Button>
              </div>
              <div className="flex gap-2">
                <select
                  className={selectStyle}
                  aria-label={gt`Parent project`}
                  value={parent}
                  onChange={(e) => setParent(e.target.value)}
                >
                  <option value="">{gt`Top level`}</option>
                  <ProjectOptions projects={index.choices} except={editing?.id} />
                </select>
                <select
                  className={selectStyle}
                  aria-label={gt`Default workspace`}
                  value={preferred}
                  onChange={(e) => setPreferred(e.target.value)}
                >
                  <option value="">{gt`Default workspace`}</option>
                  {workspaces.map((w) => (
                    <option key={w.key} value={w.key}>
                      {w.machine} · {w.path}
                    </option>
                  ))}
                </select>
              </div>
            </form>
            {duplicate && (
              <p className="text-xs text-destructive">
                <T>This name is already in use.</T>
              </p>
            )}
            <Input
              type="search"
              placeholder={gt`Search projects`}
              aria-label={gt`Search projects`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="max-h-64 overflow-y-auto">
              {paths.map(({ p, path }) => {
                const title = path.map((node) => node.name).join(" / ");
                if (!title.toLowerCase().includes(query.trim().toLowerCase())) return null;
                return (
                  <div
                    key={p.id}
                    className="flex items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-muted"
                  >
                    {p.icon ? (
                      <span>{p.icon}</span>
                    ) : (
                      <FolderIcon className="size-4 shrink-0 text-icon-muted" />
                    )}
                    <span className="flex-1 truncate">{title}</span>
                    <Button
                      variant="ghost-muted"
                      size="icon-xs"
                      aria-label={gt`Rename` + " " + p.name}
                      onClick={() => edit(p)}
                    >
                      <PencilIcon />
                    </Button>
                    {!index.automatic.has(p.id) && (
                      <Button
                        variant="ghost-muted"
                        size="icon-xs"
                        aria-label={gt`Remove project` + " " + p.name}
                        onClick={() => {
                          edit();
                          setLayout(removeProject(layout, p));
                        }}
                      >
                        <Trash2Icon />
                      </Button>
                    )}
                  </div>
                );
              })}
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
              save(layout);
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
