import type { WagentDirectory, WagentFile } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import {
  ArrowUpIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  FileTextIcon,
  FolderIcon,
  Maximize2Icon,
  Minimize2Icon,
  RefreshCwIcon,
  XIcon,
} from "lucide-react";
import { useState, useEffect } from "react";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import ChatMarkdown from "../ChatMarkdown";
import ReadOnlySourcePreview from "../files/ReadOnlySourcePreview";
import {
  PAGE_BYTES,
  JSON_LINES,
  formatJsonText,
  textPageRange,
  decodeTextPage,
} from "../files/readerText";
import { call } from "./store";

interface Reader {
  connection: string;
  sessionId: string;
  root: string;
  close: () => void;
}

type Page = typeof WagentDirectory.Type;
type FileInfo = typeof WagentFile.Type;
function FileContent({
  connection,
  sessionId,
  path,
  name,
}: {
  connection: string;
  sessionId: string;
  path: string;
  name: string;
}) {
  const gt = useGT();
  const [requestPage, setRequestPage] = useState({ index: 0 });
  const { index } = requestPage;
  const [info, setInfo] = useState<FileInfo>();
  const [text, setText] = useState<string | null>();
  const [source, setSource] = useState(false);

  const [error, setError] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Read this page from Companion and ignore replies after navigation or logout.
  useEffect(() => {
    let disposed = false;
    async function load() {
      const target = { connection, sessionId, path };
      if (!info) {
        const result = await call({ op: "fileInfo", ...target });
        if (disposed) return;
        if (result.type === "fileInfo") setInfo(result.file);
        else setError(true);
        return;
      }
      const { from: offset, length } = textPageRange(info.size, requestPage.index);
      if (!length) {
        setText("");
        return;
      }
      const result = await call({
        op: "fileRange",
        ...target,
        offset,
        length,
        version: info.version,
      });
      if (disposed) return;
      if (result.type !== "fileRange") {
        setError(true);
        return;
      }
      try {
        const bytes = Uint8Array.from(atob(result.base64), (c) => c.charCodeAt(0));
        const { text: content } = decodeTextPage(bytes, info.size, requestPage.index);
        setText(content.includes("\0") ? null : content);
      } catch {
        setText(null);
      }
    }
    void load();
    return () => {
      disposed = true;
    };
  }, [connection, sessionId, path, info, requestPage]);
  const pages = Math.ceil((info?.size ?? 0) / PAGE_BYTES);
  const markdown = /\.(md|markdown|mdx)$/iu.test(name) && pages <= 1;
  const jsonLines = JSON_LINES.test(name);
  const json = jsonLines || (/\.json$/iu.test(name) && pages <= 1);
  const change = (n: number) => {
    setRequestPage({ index: n });
    setText(undefined);
    setError(false);
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b border-border/60 px-3 py-1.5">
        <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
        {(markdown || json) && (
          <Button size="compact" variant="ghost" onClick={() => setSource(!source)}>
            {source ? gt`Preview` : gt`Source`}
          </Button>
        )}
        {pages > 1 && (
          <>
            <Button
              size="icon-xs"
              variant="ghost"
              disabled={!index}
              aria-label={gt`Previous page`}
              onClick={() => change(index - 1)}
            >
              <ChevronLeftIcon />
            </Button>
            <span className="text-xs tabular-nums text-muted-foreground">
              {index + 1} / {pages}
            </span>
            <Button
              size="icon-xs"
              variant="ghost"
              disabled={index + 1 >= pages}
              aria-label={gt`Next page`}
              onClick={() => change(index + 1)}
            >
              <ChevronRightIcon />
            </Button>
          </>
        )}
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Refresh`}
          onClick={() => {
            change(0);
            setInfo(undefined);
          }}
        >
          <RefreshCwIcon />
        </Button>
      </div>
      <div key={index} className="flex min-h-0 flex-1 flex-col">
        {error ? (
          <p className="p-4 text-sm text-muted-foreground">
            <T>Unable to load file preview.</T>
          </p>
        ) : text === undefined ? (
          <Spinner className="m-4" />
        ) : text === null ? (
          <p className="p-4 text-sm text-muted-foreground">
            <T>Only UTF-8 text files can be previewed.</T>
          </p>
        ) : markdown && !source ? (
          <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto">
            <ChatMarkdown
              className="mx-auto max-w-4xl px-6 py-5"
              text={text}
              cwd={undefined}
              extensions={{ inert: true }}
              parseRawHtml={false}
            />
          </div>
        ) : (
          <ReadOnlySourcePreview
            name={jsonLines && !source ? name + ".json" : name}
            text={json && !source ? formatJsonText(text, jsonLines) : text}
            wordWrap
          />
        )}
      </div>
    </div>
  );
}

export function WagentFiles({ connection, sessionId, root, close }: Reader) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const [folders, setFolders] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [hidden, setHidden] = useState(false);
  const [directory, setDirectory] = useState<{ cursor: string | null }>({ cursor: null });

  const [page, setPage] = useState<Page | "unsupported" | "error">();
  const path = folders.length ? [root.replace(/\/$/u, ""), ...folders].join("/") : root;
  const child = (file: string) => path.replace(/\/$/u, "") + "/" + file;
  function navigate(next: string[], anchor: string | null = null) {
    setName("");
    setPage(undefined);
    setFolders(next);
    setDirectory({ cursor: anchor });
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Read this page from Companion and ignore replies after navigation or logout.
  useEffect(() => {
    if (!path.startsWith("/")) return;
    let disposed = false;
    void call({
      op: "listFiles",
      connection,
      sessionId,
      path,
      includeHidden: hidden,
      ...(directory.cursor ? { cursor: directory.cursor } : {}),
    }).then((result) => {
      if (!disposed)
        setPage(
          result.type === "directory"
            ? result.page
            : result.type === "filesUnsupported"
              ? "unsupported"
              : "error",
        );
    });
    return () => {
      disposed = true;
    };
  }, [connection, sessionId, path, directory, hidden]);
  return (
    <aside
      aria-label={gt`File reader`}
      className={
        "@container/files flex min-h-0 flex-col border-l border-border/60 bg-background " +
        (expanded
          ? "absolute inset-0 z-20"
          : "w-[min(50%,54rem)] shrink-0 @max-3xl:absolute @max-3xl:inset-0 @max-3xl:z-20 @max-3xl:w-full")
      }
    >
      <header className="flex items-center gap-1 border-b border-border/60 px-3 py-2">
        <Button
          aria-label={gt`Back`}
          disabled={!folders.length && !name}
          size="icon-sm"
          variant="ghost-muted"
          onClick={() => (name ? setName("") : navigate(folders.slice(0, -1)))}
        >
          <ArrowUpIcon />
        </Button>
        <span className="min-w-0 flex-1 truncate text-sm font-medium" dir="rtl">
          <bdi>{path}</bdi>
        </span>
        <Button
          aria-label={gt`Show hidden files`}
          title={gt`Show hidden files`}
          aria-pressed={hidden}
          variant={hidden ? "secondary" : "ghost-muted"}
          size="icon-sm"
          onClick={() => {
            setHidden(!hidden);
            navigate(folders);
          }}
        >
          <EyeIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label={gt`Refresh directory`}
          onClick={() => navigate(folders)}
        >
          <RefreshCwIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost-muted"
          className="max-lg:hidden"
          aria-label={expanded ? gt`Collapse` : gt`Expand`}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <Minimize2Icon /> : <Maximize2Icon />}
        </Button>
        <Button size="icon-sm" variant="ghost-muted" aria-label={gt`Close`} onClick={close}>
          <XIcon />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <div
          className={
            "min-h-0 overflow-y-auto p-2 " +
            (name ? "hidden w-48 shrink-0 border-r border-border/60 @2xl/files:block" : "w-full")
          }
        >
          {!path.startsWith("/") ? (
            <p className="p-3 text-sm text-muted-foreground">
              <T>Unable to open this directory.</T>
            </p>
          ) : !page ? (
            <Spinner className="m-4" />
          ) : typeof page === "string" ? (
            <p className="p-3 text-sm text-muted-foreground">
              {page === "unsupported"
                ? gt`This Companion does not support the file reader.`
                : gt`Unable to open this directory.`}
            </p>
          ) : (
            <>
              {page.entries.map((entry) => (
                <button
                  key={entry.name}

                  type="button"
                  disabled={entry.kind === "other" || entry.kind === "symlink"}
                  aria-current={name === entry.name ? "page" : undefined}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent disabled:opacity-50 aria-current:bg-muted"
                  onClick={() =>
                    entry.kind === "directory"
                      ? navigate([...folders, entry.name])
                      : setName(entry.name)
                  }
                >
                  {entry.kind === "directory" ? (
                    <FolderIcon className="size-4 shrink-0 text-primary" />
                  ) : (
                    <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="truncate">{entry.name}</span>
                </button>
              ))}
              {!page.entries.length && (
                <p className="px-2 py-4 text-sm text-muted-foreground">
                  <T>Empty directory</T>
                </p>
              )}
              {(page.nextCursor || page.previousCursor) && (
                <div role="group" aria-label={path} className="flex justify-between p-2">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={gt`Previous page`}
                    disabled={!page.previousCursor}
                    onClick={() => navigate(folders, page.previousCursor)}
                  >
                    <ChevronLeftIcon />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={gt`Next page`}
                    disabled={!page.nextCursor}
                    onClick={() => navigate(folders, page.nextCursor)}
                  >
                    <ChevronRightIcon />
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
        {name && (
          <FileContent
            key={child(name)}
            connection={connection}
            sessionId={sessionId}
            path={child(name)}
            name={name}
          />
        )}
      </div>
    </aside>
  );
}
