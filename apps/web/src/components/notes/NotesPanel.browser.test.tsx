import "../../index.css";
import { it, expect, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render, act } from "../../../test/render";
import { SidebarProvider } from "../ui/sidebar";
import { NotesHost } from "./NotesPanel";
import { deleteNote, openNotes, useNotebook } from "./store";

it("opens an independent notebook, retains a split width and synchronizes live checkboxes with tasks", async () => {
  await page.viewport(1280, 800);
  const before = useNotebook.getState();
  const cleanup = new DisposableStack();
  cleanup.defer(() => {
    localStorage.removeItem("notes.folders");
    localStorage.removeItem("notes.width");
    useNotebook.setState(before, true);
  });
  using _cleanup = cleanup;
  openNotes();
  await using screen = await render(
    <SidebarProvider>
      <NotesHost />
    </SidebarProvider>,
    { router: "/" },
  );
  const button = (name: string) => screen.getByRole("button", { name, exact: true });
  await expect.element(button("New folder")).toBeVisible();
  await userEvent.click(button("New folder"));
  await screen.getByLabelText("Folder name").fill("Ideas");
  await userEvent.click(button("Save"));
  await userEvent.click(button("New note · Ideas"));
  const current = () =>
    useNotebook.getState().notes.find((n) => n.id === useNotebook.getState().selected)!;
  await expect.element(screen.getByLabelText("Note title")).toBeVisible();
  expect(current().folder).toBe("Ideas");
  expect(current().sources).toBeUndefined();
  await screen.getByLabelText("Note title").fill("Research");
  await expect.element(screen.getByText("Add a task")).not.toBeInTheDocument();
  await userEvent.click(button("Expand"));
  await expect.element(screen.getByLabelText("Search notes")).toBeVisible();
  await userEvent.click(screen.getByRole("textbox", { name: "Note content" }));
  await userEvent.keyboard(
    "## Hello{Enter}{Enter}- [[ ] Run it{Enter}{Enter}```txt{Enter}- [[ ] Demo{Enter}```{Enter}{Enter}Body",
  );
  await expect.poll(() => current().body).toContain("- [ ] Run it");
  await userEvent.click(screen.getByLabelText("Note title"));
  await expect.element(screen.getByRole("heading", { name: "Hello" })).toBeVisible();
  const box = screen.getByRole("checkbox", { name: "Toggle task" });
  await expect.element(box).toBeVisible();
  await userEvent.click(box);
  await expect.poll(() => current().body).toContain("- [x] Run it");
  expect(current().tasks).toHaveLength(1);
  await userEvent.click(button("Tasks"));
  await userEvent.click(screen.getByRole("combobox", { name: "Tasks" }));
  await userEvent.click(page.getByRole("option", { name: "Completed" }));
  await userEvent.click(screen.getByRole("checkbox", { name: "Run it" }));
  expect(current().body).toContain("- [ ] Run it");
  await userEvent.click(screen.getByRole("combobox", { name: "Tasks" }));
  await userEvent.click(page.getByRole("option", { name: "Open tasks" }));
  await userEvent.click(button("Run it"));
  await expect.element(screen.getByRole("textbox", { name: "Note content" })).toBeVisible();
  await expect.element(screen.getByText("- [ ] Run it", { exact: true })).toBeVisible();
  await userEvent.click(button("Collapse"));
  const resize = button("Resize notes");
  resize.element().focus();
  await userEvent.keyboard("{ArrowLeft}");
  expect(localStorage.getItem("notes.width")).toBe("432");
  const id = current().id;
  await act(async () => {
    openNotes();
  });
  await act(async () => {
    openNotes();
  });
  expect(screen.container.querySelector("[data-notes-panel]")?.getBoundingClientRect().width).toBe(
    432,
  );
  expect(current().id).toBe(id);
  await act(async () => {
    deleteNote(id);
  });
  await vi.waitFor(() => expect(useNotebook.getState().notes.some((n) => n.id === id)).toBe(false));
});
