import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { EditorState, StateEffect, StateField, Transaction, type Range } from "@codemirror/state";
import { EditorView, Decoration, WidgetType, keymap, placeholder } from "@codemirror/view";
import { useGT } from "gt-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ChatMarkdown from "../ChatMarkdown";
import { editBody, noteParser, type Note } from "./model";
import { changeNote, useNotebook } from "./store";

const focus = StateEffect.define<boolean>();
const raw = StateEffect.define<boolean>();
type Block = { node: HTMLElement; text: string; from: number };
type Mount = (node: HTMLElement, block?: Block) => void;

// Widgets are portals so Markdown keeps the same theme, translations and router as chat.
class Preview extends WidgetType {
  constructor(
    readonly text: string,
    readonly from: number,
    readonly mount: Mount,
  ) {
    super();
  }
  override eq(other: Preview) {
    return this.text === other.text && this.from === other.from;
  }
  toDOM(view: EditorView) {
    const node = document.createElement("div");
    node.className = "cursor-text whitespace-normal [overflow-wrap:anywhere] py-0.5";
    node.contentEditable = "false";
    node.addEventListener("mousedown", (event) => {
      if (event.button !== 0 || (event.target as Element).closest("button,input,a,summary")) return;
      event.preventDefault();
      const fraction = (event.clientY - node.getBoundingClientRect().top) / node.offsetHeight;
      const lines = this.text.split("\n");
      const line = Math.max(1, Math.min(lines.length, Math.ceil(fraction * lines.length)));
      const anchor = this.from + lines.slice(0, line).join("\n").length;
      view.dispatch({ selection: { anchor }, effects: focus.of(true) });
      view.focus();
      const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (position !== null && position >= this.from && position <= this.from + this.text.length)
        view.dispatch({ selection: { anchor: position } });
    });
    this.mount(node, { node, text: this.text, from: this.from });
    return node;
  }
  override destroy(node: HTMLElement) {
    this.mount(node);
  }
}

function previews(state: EditorState, editing: boolean, mount: Mount) {
  const text = state.doc.toString();
  const selection = state.selection.main;
  const ranges: Range<Decoration>[] = [];
  const add = (from: number, to: number) => {
    if (from >= to || (editing && selection.from <= to && selection.to >= from)) return;
    const widget = new Preview(text.slice(from, to), from, mount);
    ranges.push(Decoration.replace({ widget, block: true }).range(from, to));
  };
  for (let node = noteParser.parse(text).topNode.firstChild; node; node = node.nextSibling) {
    // Keep structural blocks (fences, tables, display math) intact when editing them.
    if (node.name === "BulletList") {
      for (let item = node.firstChild; item; item = item.nextSibling) add(item.from, item.to);
    } else if (node.name === "Paragraph" && !text.slice(node.from, node.to).includes("$$")) {
      let start = node.from;
      while (start < node.to) {
        const end = state.doc.lineAt(start).to;
        add(start, end);
        start = end + 1;
      }
    } else add(node.from, node.to);
  }
  return Decoration.set(ranges);
}

function livePreview(mount: Mount) {
  return StateField.define({
    create: (state) => ({ editing: false, source: false, ranges: previews(state, false, mount) }),
    update(value, tr) {
      const editing = tr.effects.find((e) => e.is(focus))?.value ?? value.editing;
      const source = tr.effects.find((e) => e.is(raw))?.value ?? value.source;
      if (!tr.docChanged && editing === value.editing && source === value.source) {
        const before = tr.startState.selection.main;
        const after = tr.state.selection.main;
        const doc = tr.state.doc;
        if (
          !tr.selection ||
          !editing ||
          source ||
          (doc.lineAt(before.from).from === doc.lineAt(after.from).from &&
            doc.lineAt(before.to).from === doc.lineAt(after.to).from)
        )
          return value;
      }
      return {
        editing,
        source,
        ranges: source ? Decoration.none : previews(tr.state, editing, mount),
      };
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.ranges),
  });
}

export function NoteMarkdown({ note, source }: { note: Note; source: boolean }) {
  const gt = useGT();
  const parent = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const label = gt`Note content`;
  const hint = gt`Write Markdown or type - [ ] for a task…`;
  const { id, body } = note;
  const initial = useRef(body);
  const line = useNotebook((s) => s.line);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Mount and dispose the native CodeMirror view and its Markdown widget portals.
  useLayoutEffect(() => {
    const mounted = new Map<HTMLElement, Block>();
    let queued = false;
    const mount: Mount = (node, block) => {
      if (block) mounted.set(node, block);
      else mounted.delete(node);
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (editor.current === view) setBlocks([...mounted.values()]);
      });
    };
    const view = new EditorView({
      parent: parent.current!,
      doc: initial.current,
      extensions: [
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.contentAttributes.of({ "aria-label": label, "aria-multiline": "true" }),
        placeholder(hint),
        EditorView.lineWrapping,
        EditorView.theme({
          "&.cm-focused": { outline: "none" },
          ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.7", overflow: "visible" },
          ".cm-content": { minHeight: "13rem", padding: "0", caretColor: "currentColor" },
          ".cm-line": { padding: "0" },
          ".cm-placeholder": { color: "var(--muted-foreground)" },
        }),
        EditorView.focusChangeEffect.of((_, value) => focus.of(value)),
        livePreview(mount),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          const text = update.state.doc.toString();
          initial.current = text;
          changeNote(id, (n) => (n.body === text ? n : editBody(n, text)));
        }),
      ],
    });
    editor.current = view;
    if (!initial.current) view.focus();
    return () => {
      editor.current = null;
      view.destroy();
    };
  }, [id, hint, label]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Apply external edits such as a new recurring task to the CodeMirror document.
  useLayoutEffect(() => {
    const view = editor.current!;
    if (view.state.doc.toString() !== body)
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: body },
        annotations: Transaction.addToHistory.of(false),
      });
  }, [body]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Toggle the CodeMirror decoration field from the source preference.
  useLayoutEffect(() => {
    editor.current?.dispatch({ effects: raw.of(source) });
  }, [source]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Scroll the external editor to the requested task exactly once.
  useLayoutEffect(() => {
    if (line === null) return;
    const view = editor.current!;
    const anchor = view.state.doc.line(Math.min(line + 1, view.state.doc.lines)).from;
    view.dispatch({
      selection: { anchor },
      effects: [focus.of(true), EditorView.scrollIntoView(anchor, { y: "center" })],
    });
    view.focus();
    useNotebook.setState({ line: null });
  }, [line]);
  return (
    <>
      <div ref={parent} className={source ? "font-mono text-sm" : "text-sm"} />
      {blocks.map(({ node, text, from }) =>
        createPortal(
          <ChatMarkdown
            text={text}
            cwd={undefined}
            parseRawHtml={false}
            extensions={{ inert: true }}
            onTaskListChange={({ markerOffset, checked }) => {
              const view = editor.current;
              if (!view || view.state.sliceDoc(from, from + text.length) !== text) return;
              const pos = from + markerOffset + 1;
              view.dispatch({ changes: { from: pos, to: pos + 1, insert: checked ? "x" : " " } });
            }}
          />,
          node,
        ),
      )}
    </>
  );
}
