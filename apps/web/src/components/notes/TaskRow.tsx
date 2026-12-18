import { T, useGT } from "gt-react";
import { Clock3Icon, CalendarDaysIcon, MessageSquarePlusIcon, PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Select, SelectTrigger, SelectItem, SelectPopup } from "../ui/select";
import { toastManager } from "../ui/toast";
import { type Note, type Task, toggleTask } from "./model";
import { changeNote, showNote } from "./store";
import { ThreadLink, type Links, type Quote } from "./links";

export function Choice<K extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: Map<K, string>;
  value: K;
  onChange: (value: K) => void;
  label: string;
}) {
  return (
    <Select<K>
      value={value}
      onValueChange={(v) => {
        if (v !== null) onChange(v);
      }}
    >
      <SelectTrigger size="compact" variant="ghost" aria-label={label}>
        <span className="truncate">{items.get(value) ?? label}</span>
      </SelectTrigger>
      <SelectPopup>
        {Array.from(items, ([k, v]) => (
          <SelectItem key={k} value={k}>
            {v}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

export function QuickTask({ add, today }: { add: (text: string) => boolean; today: boolean }) {
  const gt = useGT();
  const [text, setText] = useState("");
  return (
    <form
      className="flex w-full items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        if (add(text.trim())) setText("");
        else
          toastManager.add({
            title: gt`Close the code block before adding a task.`,
            type: "error",
          });
      }}
    >
      <Input
        size="sm"
        placeholder={today ? gt`Add to today…` : gt`Add a task…`}
        aria-label={gt`Add a task`}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Button
        variant="ghost"
        size="icon-sm"
        type="submit"
        disabled={!text.trim()}
        aria-label={gt`Add a task`}
      >
        <PlusIcon />
      </Button>
    </form>
  );
}

export interface RowProps {
  now: string;
  links: Links;
  quote: (q: Quote) => void;
}
export function TaskRow({
  note,
  task,
  now,
  links,
  quote,
  parent,
}: { note: Note; task: Task; parent?: string } & RowProps) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const due = task.due ?? "";
  const today = now.slice(0, 10);
  const schedule = due
    ? due.slice(0, 10) === today
      ? gt`Today` + " " + due.slice(11)
      : due.replace("T", " ")
    : gt`Schedule`;
  function patch(fields: Partial<Task>) {
    changeNote(note.id, (n) => ({
      ...n,
      tasks: n.tasks.map((t) => (t.id === task.id ? { ...t, ...fields } : t)),
    }));
  }
  const repeats = new Map([
    ["", gt`Never repeat`],
    ["day", gt`Daily`],
    ["week", gt`Weekly`],
  ] as const);
  return (
    <div className="group/task border-b border-border/50 py-3 last:border-none">
      <div className="flex items-start gap-2">
        <div className="mt-0.5 flex">
          <Checkbox
            checked={task.done}
            aria-label={task.text}
            onCheckedChange={() => changeNote(note.id, (n) => toggleTask(n, task.id))}
          />
        </div>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            className={
              "block w-full text-left text-sm wrap-anywhere " +
              (task.done ? "text-muted-foreground line-through" : "")
            }
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
          >
            {task.text}
          </button>
          {parent && (
            <button
              type="button"
              className="mt-1 block max-w-full truncate text-xs text-muted-foreground hover:underline"
              onClick={() => showNote(note.id)}
            >
              {parent}
            </button>
          )}
          {task.agent && (
            <div className="mt-1 flex min-w-0 items-center">
              <ThreadLink source={task.agent} links={links} agent={task.text} />
              <Button
                size="icon-micro"
                variant="ghost-muted"
                aria-label={gt`Unlink thread`}
                onClick={() => patch({ agent: null })}
              >
                <XIcon />
              </Button>
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1 text-muted-foreground pointer-fine:opacity-70 group-hover/task:opacity-100 focus-within:opacity-100">
          <Button
            variant="ghost-muted"
            size="icon-xs"
            title={gt`Schedule`}
            aria-label={gt`Schedule`}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <CalendarDaysIcon />
          </Button>
          <Button
            variant="ghost-muted"
            size="icon-xs"
            title={gt`Add to chat`}
            aria-label={gt`Add to chat`}
            onClick={() =>
              quote({ text: task.text, project: note.project, linked: (agent) => patch({ agent }) })
            }
          >
            <MessageSquarePlusIcon />
          </Button>
        </div>
      </div>
      {due && !expanded && (
        <button
          type="button"
          className={
            "mt-1.5 ml-6 inline-flex items-center gap-1 text-xs tabular-nums " +
            (task.done
              ? "text-muted-foreground"
              : due < now
                ? "text-destructive"
                : due.slice(0, 10) === today
                  ? "text-primary"
                  : "text-muted-foreground")
          }
          onClick={() => setExpanded(true)}
        >
          <Clock3Icon className="size-3" />
          {schedule}
          {task.repeat ? " · " + repeats.get(task.repeat) : ""}
        </button>
      )}
      {expanded && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-lg bg-muted/50 p-2">
          <div>
            <Input
              type="datetime-local"
              size="sm"
              aria-label={gt`Due date`}
              value={due}
              onChange={(e) => {
                const value = e.target.value;
                patch({ due: value, notified: false, ...(!value && { repeat: "" }) });
              }}
            />
          </div>
          <Button
            size="compact"
            variant="ghost"
            onClick={() => patch({ due: today + "T23:59", notified: false })}
          >
            <T>Today</T>
          </Button>
          {due && (
            <>
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Clear date`}
                onClick={() => patch({ due: "", repeat: "", notified: false })}
              >
                <XIcon />
              </Button>
              {!task.done && (
                <Choice
                  items={repeats}
                  value={task.repeat ?? ""}
                  label={gt`Repeat`}
                  onChange={(repeat) => patch({ repeat })}
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
