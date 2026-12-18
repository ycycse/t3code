import { T, useGT } from "gt-react";
import { PencilIcon, PlusIcon, SquareTerminalIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { SidebarHeaderIconButton } from "../sidebar/SidebarThreadHeader";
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
import type { TerminalGroup, useTerminalWorkspace } from "./useTerminalWorkspace";

export function WorkspaceAction({
  workspace,
  target,
  onCreateFromSidebar,
}: {
  workspace: ReturnType<typeof useTerminalWorkspace>;
  target?: TerminalGroup;
  onCreateFromSidebar?: () => void;
}) {
  const gt = useGT();
  const [value, setValue] = useState<string | null>(null);
  const title = target ? gt`Rename workspace` : gt`New workspace`;
  const name = value?.trim();
  const duplicate = workspace.groups.some(
    (g) =>
      g.id !== target?.id &&
      (g.name || gt`Terminal workspace`).toLowerCase() === name?.toLowerCase(),
  );
  return (
    <>
      {onCreateFromSidebar ? (
        <SidebarHeaderIconButton label={gt`New terminal workspace`} onClick={() => setValue("")}>
          <SquareTerminalIcon />
          <span className="absolute right-0.5 bottom-0.5 rounded-full bg-sidebar">
            <PlusIcon className="size-2.5" strokeWidth={3} />
          </span>
        </SidebarHeaderIconButton>
      ) : (
        <Button
          aria-label={title}
          title={title}
          size="icon-xs"
          variant="ghost-muted"
          onClick={() => setValue(target ? target.name || gt`Terminal workspace` : "")}
        >
          {target ? <PencilIcon /> : <PlusIcon />}
        </Button>
      )}
      <Dialog
        open={value !== null}
        onOpenChange={(open) => {
          if (!open) setValue(null);
        }}
      >
        <DialogPopup className="max-w-sm">
          <form
            className="flex min-h-0 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              if (!name || duplicate) return;
              workspace.nameGroup(name, target);
              setValue(null);
              if (!target) onCreateFromSidebar?.();
            }}
          >
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
            </DialogHeader>
            <DialogPanel>
              <Input
                aria-label={title}
                placeholder={gt`Workspace name`}
                value={value ?? ""}
                autoFocus
                maxLength={80}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => setValue(event.target.value)}
              />
              {duplicate && (
                <p className="text-xs text-destructive">
                  <T>This name is already in use.</T>
                </p>
              )}
            </DialogPanel>
            <DialogFooter>
              {target && !target.tabs.length && (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost-muted"
                  className="mr-auto"
                  title={gt`Remove empty workspace`}
                  aria-label={gt`Remove empty workspace`}
                  onClick={() => {
                    workspace.removeEmptyGroup(target.id);
                    setValue(null);
                  }}
                >
                  <Trash2Icon />
                </Button>
              )}
              <Button type="button" variant="outline" onClick={() => setValue(null)}>
                <T>Cancel</T>
              </Button>
              <Button type="submit" disabled={!name || duplicate}>
                {target ? gt`Save` : gt`Create`}
              </Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </>
  );
}
