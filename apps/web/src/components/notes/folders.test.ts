import { expect, it } from "vite-plus/test";
import { folderChange, noteFolders } from "./folders";
import { editBody, type Note } from "./model";
import { markdown, notePath } from "./files";

it("moves only the chosen subtree and rejects cycles, collisions and path separators", () => {
  const folders = ["Lab", "Lab/NLP", "Lab/NLP/Models", "Lab/NLP2", "Archive"];
  const change = folderChange(folders, "Lab/NLP", "Archive", "Text")!;
  expect(change.next).toEqual([
    "Lab",
    "Archive/Text",
    "Archive/Text/Models",
    "Lab/NLP2",
    "Archive",
  ]);
  expect(change.move("Lab/NLP/Models")).toBe("Archive/Text/Models");
  expect(change.move("Lab/NLP2")).toBe("Lab/NLP2");
  expect(folderChange(folders, "Lab", "Lab/NLP", "Loop")).toBeNull();
  expect(folderChange(folders, "Lab/NLP", "", "archive")).toBeNull();
  for (const name of ["..", "a/b", " ", ".t3", "a\\b"])
    expect(folderChange(folders, "", "Lab", name)).toBeNull();
});

it("recovers parent folders and keeps private links and task metadata out of Markdown", () => {
  const n: Note = {
    id: "abcd",
    folder: "Lab/NLP",
    revision: "r",
    title: "A/B",
    body: "",
    updated: 1,
    tasks: [],
  };
  const note = editBody(n, "- [ ] Train");
  expect(noteFolders([], [note])).toEqual(["Lab", "Lab/NLP"]);
  expect(notePath(note)).toBe("Lab/NLP/A_B--abcd.md");
  note.tasks[0]!.due = "2027-01-02T09:00";
  expect(markdown(note)).toBe("# A/B\n\n- [ ] Train");
});
