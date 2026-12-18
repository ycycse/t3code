import type { DraftId } from "../../composerDraftStore";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { randomUUID } from "../../lib/utils";

export interface Source {
  ref: ScopedThreadRef;
  remote: boolean;
  title: string;
  updatedAt: string;
  runId?: string;
  draftId?: DraftId;
}

export interface Task {
  id: string;
  line: number;
  text: string;
  done: boolean;
  due?: string;
  notified?: boolean;
  repeat?: "day" | "week" | "";
  agent?: Source | null;
}
export interface Note {
  id: string;
  project: string;
  projectName?: string;
  title: string;
  body: string;
  tasks: Task[];
  source?: Source;
  pinned?: boolean;
  inbox?: boolean;
  updated: number;
  revision: string;
}
export type Filter = "all" | "today" | "planned" | "inbox" | "agent" | "done";

export function inFilter(task: Task, filter: Filter, today: string) {
  if (filter === "done") return task.done;
  if (task.done) return false;
  switch (filter) {
    case "all":
      return true;
    case "agent":
      return Boolean(task.agent);
    case "inbox":
      return !task.due;
    case "today":
      return Boolean(task.due && task.due.slice(0, 10) <= today);
    case "planned":
      return Boolean(task.due && task.due.slice(0, 10) > today);
  }
}

const checkboxMark = /^(\s*[-*+]\s+\[)[ xX](?=\])/u;
const checkbox = /^(\s*[-*+]\s+\[)([ xX])\]\s*(.*)$/u;

// Keep the Markdown authoritative, and keep deadlines attached to tasks when lines move.
export function editBody(note: Note, body: string): Note {
  const rows: Pick<Task, "line" | "text" | "done">[] = [];
  let fence = "";
  for (const [line, value] of body.split("\n").entries()) {
    const marker = /^\s*(`{3,}|~{3,})/u.exec(value)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && marker === value.trim()) fence = "";
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    const match = checkbox.exec(value);
    const text = match?.[3]?.trim();
    if (match) rows.push({ line, text: text ?? "", done: match[2] !== " " });
  }
  const byLine = new Map(note.tasks.map((t) => [t.line, t]));
  const matches = rows.map((row) => {
    const same = byLine.get(row.line);
    if (same?.text !== row.text || same.done !== row.done) return undefined;
    byLine.delete(row.line);
    return same;
  });
  const key = (task: Pick<Task, "text" | "done">) => (task.done ? "x" : " ") + task.text;
  const moved = new Map<string, Task[]>();
  for (const task of byLine.values()) {
    const group = moved.get(key(task)) ?? [];
    group.push(task);
    moved.set(key(task), group);
  }
  for (const [index, row] of rows.entries()) {
    if (matches[index]) continue;
    const original = moved.get(key(row))?.shift();
    if (original) byLine.delete(original.line);
    matches[index] = original;
  }
  const lines = body.split("\n");
  const tasks: Task[] = [];
  let offset = 0;
  for (const [index, row] of rows.entries()) {
    const original = matches[index] ?? byLine.get(row.line);
    const task: Task = { ...(original ?? { id: randomUUID() }), ...row, line: row.line + offset };
    tasks.push(task);
    if (task.done && original && !original.done && task.repeat && task.due) {
      const date = new Date(task.due);
      date.setDate(date.getDate() + (task.repeat === "week" ? 7 : 1));
      tasks.push({
        id: randomUUID(),
        line: task.line + 1,
        text: task.text,
        done: false,
        due: localMinute(date),
        repeat: task.repeat,
      });
      lines.splice(task.line + 1, 0, lines[task.line]!.replace(checkboxMark, "$1 "));
      task.repeat = "";
      offset++;
    }
  }
  return { ...note, body: offset ? lines.join("\n") : body, tasks };
}

export function localMinute(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-") +
    "T" +
    pad(date.getHours()) +
    ":" +
    pad(date.getMinutes())
  );
}

export function toggleTask(note: Note, id: string): Note {
  const item = note.tasks.find((task) => task.id === id);
  if (!item) return note;
  const lines = note.body.split("\n");
  const line = lines[item.line];
  if (!line) return note;
  lines[item.line] = line.replace(checkboxMark, item.done ? "$1 " : "$1x");
  return editBody(note, lines.join("\n"));
}

export function appendTask(note: Note, text: string, due: string) {
  const line = "- [ ] " + text.trim();
  const updated = editBody(note, note.body ? note.body + "\n" + line : line);
  const task = updated.tasks.at(-1);
  if (!task || task.line !== updated.body.split("\n").length - 1) return null;
  return { ...updated, tasks: updated.tasks.map((t) => (t === task ? { ...t, due } : t)) };
}

export function excerpt(text: string) {
  const ticks = text.match(/`+/gu)?.reduce((max, run) => Math.max(max, run.length), 2) ?? 2;
  const fence = "`".repeat(ticks + 1);
  return fence + "text\n" + text + "\n" + fence;
}
