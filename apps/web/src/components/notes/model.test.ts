import { expect, it } from "vite-plus/test";
import { appendTask, editBody, excerpt, inFilter, toggleTask, type Note } from "./model";

const blank: Note = {
  id: "note",
  body: "",
  tasks: [],
  revision: "initial",
  title: "",
  updated: 0,
};

it("keeps schedules with the right task when two items move and one is renamed", () => {
  const a = appendTask(blank, "One", "2026-12-10T10:00")!;
  const b = appendTask(a, "Two", "2026-12-12T12:00")!;
  const reordered = editBody(b, "Notes\n- [ ] Two\n- [ ] One");
  const edited = editBody(reordered, "Notes\n- [ ] Two\n- [ ] First");
  expect(edited.tasks.map((t) => t.due)).toEqual(["2026-12-12T12:00", "2026-12-10T10:00"]);
  const checked = toggleTask(edited, b.tasks[0]!.id);
  expect(checked.body).toBe("Notes\n- [ ] Two\n- [x] First");
  expect(checked.tasks.map((t) => t.done)).toEqual([false, true]);
});

it("never treats pasted code or excerpts as tasks, even with embedded fences", () => {
  const text = excerpt("output\n```\n- [ ] not a task\n```");
  const note = editBody(blank, text + "\n~~~md\n- [x] example\n~~~\n  - [ ] child");
  expect(note.tasks.map((t) => t.text)).toEqual(["child"]);
  expect(toggleTask(note, note.tasks[0]!.id).body).toContain("  - [x] child");
  expect(appendTask(editBody(blank, "```ts"), "invisible", "")).toBeNull();
});

it("does not transfer metadata to another identically named item on completion", () => {
  const a = appendTask(blank, "Run", "2026-12-10T10:00")!;
  const b = appendTask(a, "Run", "2026-12-12T12:00")!;
  const checked = toggleTask(b, b.tasks[1]!.id);
  expect(checked.body).toBe("- [ ] Run\n- [x] Run");
  expect(checked.tasks.filter((t) => inFilter(t, "today", "2026-12-11"))).toEqual(a.tasks);
  expect(checked.tasks.filter((t) => inFilter(t, "done", "2026-12-11"))[0]?.due).toBe(
    "2026-12-12T12:00",
  );
});

it("keeps the completed occurrence and schedules only one next occurrence across year end", () => {
  const note = appendTask(blank, "Review", "2026-12-31T09:00")!;
  const task = note.tasks[0]!;
  const done = toggleTask(
    { ...note, tasks: [{ ...task, repeat: "week", notified: true }] },
    task.id,
  );
  expect(done.tasks).toMatchObject([
    { done: true },
    { done: false, due: "2027-01-07T09:00", repeat: "week" },
  ]);
  expect(done.tasks[1]?.notified).toBeUndefined();
  expect(toggleTask(toggleTask(done, task.id), task.id).tasks).toHaveLength(2);
});

it("keeps each duplicate's identity while typing over the first label", () => {
  const a = appendTask(blank, "Run", "2026-12-10T10:00")!;
  const b = appendTask(a, "Run", "2026-12-12T12:00")!;
  const erased = editBody(b, "- [ ] \n- [ ] Run");
  const renamed = editBody(erased, "- [ ] Repeat\n- [ ] Run");
  expect(renamed.tasks).toEqual([{ ...b.tasks[0], text: "Repeat" }, b.tasks[1]]);
});

it("keeps the next occurrence outside an open code block when checking Markdown by hand", () => {
  const a = appendTask(blank, "Review", "2026-12-31T09:00")!;
  const edited = editBody(
    { ...a, tasks: [{ ...a.tasks[0]!, repeat: "day" }] },
    "  * [x]  Review  \n```ts",
  );
  expect(edited.body).toBe("  * [x]  Review  \n  * [ ]  Review  \n```ts");
  expect(editBody(edited, edited.body + "\n...").tasks[1]?.due).toBe("2027-01-01T09:00");
});

it("does not regenerate or reschedule a recurring task when editing surrounding Markdown", () => {
  const initial = appendTask(blank, "Run", "2026-12-10T12:00")!;
  const first = initial.tasks[0]!;
  const next = toggleTask({ ...initial, tasks: [{ ...first, repeat: "day" }] }, first.id);
  const moved = editBody(next, "# Heading\n" + next.body);
  expect(moved.tasks).toEqual(next.tasks.map((t) => ({ ...t, line: t.line + 1 })));
  const removed = editBody(moved, "# Heading\n- [ ] Run");
  expect(removed.tasks).toEqual([next.tasks[1]]);
});

it("recognizes numbered and quoted checkboxes without changing the list marker", () => {
  const note = editBody(blank, "1. [ ] One\n2) [x] Two\n> - [ ] Three");
  expect(note.tasks.map((task) => task.text)).toEqual(["One", "Two", "Three"]);
  const checked = note.tasks.reduce((n, t) => toggleTask(n, t.id), note);
  expect(checked.body).toBe("1. [x] One\n2) [ ] Two\n> - [x] Three");
});

it("does not put tasks from quoted code, indented examples or missing delimiters into the inbox", () => {
  const body =
    "    - [ ] indentation\n\n> ```\n> - [ ] fenced\n> ```\n\n- [ ]missing space\n- [ ] real";
  const note = editBody(blank, body);
  expect(note.tasks.map((t) => t.text)).toEqual(["real"]);
  expect(toggleTask(note, note.tasks[0]!.id).body).toBe(body.replace("[ ] real", "[x] real"));
});
