import {
  WAGENT_PROCESS_PAGE_SIZE,
  type WagentProcessGroup,
  type WagentProcessPage,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { call } from "./store";

function Step({ entry }: { entry: WagentProcessPage["entries"][number] }) {
  const gt = useGT();
  switch (entry.kind) {
    case "commentary":
      return entry.text;
    case "command":
      return <code>{entry.command}</code>;
    case "fileChange":
      return <code>{entry.changes.map((file) => file.path).join("\n")}</code>;
    case "image":
      return <code>{entry.path}</code>;
    case "tool":
      return entry.name;
    case "subagent":
      return entry.name || gt`Subagent`;
    case "compaction":
      return gt`Context compacted`;
  }
}

// Mounted only on expansion, keyed by the session and group so live updates preserve the page.
export function WagentProcess({
  connection,
  sessionId,
  group: { turnId, groupId, revision },
  preview,
}: {
  connection: string;
  sessionId: string;
  group: WagentProcessGroup;
  preview: string | undefined;
}) {
  const gt = useGT();
  const [offset, setOffset] = useState(0);
  const [loaded, setLoaded] = useState<{ revision: string; page: WagentProcessPage | null }>();
  const page = loaded?.revision === revision ? loaded.page : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetch the opened process page and discard results after navigation or collapse
  useEffect(() => {
    let closed = false;
    void call({
      op: "process",
      connection,
      sessionId,
      turnId,
      groupId,
      revision,
      page: preview ? "latestCommentary" : offset,
    }).then((result) => {
      if (closed) return;
      if (result.type === "error" && result.code === "conflict" && offset > 0) setOffset(0);
      else setLoaded({ revision, page: result.type === "process" ? result.page : null });
    });
    return () => {
      closed = true;
    };
  }, [connection, sessionId, turnId, groupId, revision, offset, preview]);

  if (preview) {
    const entry = page?.entries[0];
    const text = entry?.kind === "commentary" ? entry.text.trim() : "";
    if (text.startsWith(preview.slice(0, -1))) return text;
    return (
      <>
        {preview}
        <span role="status" className="ms-2 text-xs text-muted-foreground">
          {page === undefined ? gt`Loading…` : gt`Full text unavailable`}
        </span>
      </>
    );
  }
  if (page === undefined) return <span role="status">{gt`Loading…`}</span>;
  if (!page) return <span role="alert">{gt`Could not load earlier activity.`}</span>;
  const end = page.offset + page.entries.length;
  const go = (next: number) => {
    setLoaded(undefined);
    setOffset(next);
  };
  return (
    <div className="text-sm text-foreground/85">
      <ol start={offset + 1} className="list-decimal space-y-1.5 ps-7 marker:text-muted-foreground">
        {page.entries.map((entry) => (
          <li key={entry.id} className="whitespace-pre-wrap wrap-anywhere">
            <Step entry={entry} />
          </li>
        ))}
      </ol>
      {offset > 0 || end < page.total ? (
        <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          <Button
            size="compact"
            variant="ghost"
            disabled={offset === 0}
            onClick={() => go(Math.max(0, offset - WAGENT_PROCESS_PAGE_SIZE))}
          >{gt`Previous`}</Button>
          <span>
            {offset + 1}–{end} / {page.total}
          </span>
          <Button
            size="compact"
            variant="ghost"
            disabled={end >= page.total}
            onClick={() => go(end)}
          >{gt`Next`}</Button>
        </div>
      ) : null}
    </div>
  );
}
