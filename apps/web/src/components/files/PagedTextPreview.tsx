import { useEffect, useImperativeHandle, useState, type RefObject } from "react";
import { T, useGT, useMessages } from "gt-react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
} from "lucide-react";
import { formatAttachmentSize } from "@t3tools/client-runtime/state/attachments";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { Input } from "~/components/ui/input";
import {
  FileSurfaceAction,
  FileSurfaceFailure,
  FileSurfaceLoading,
  FileSurfaceNotice,
} from "./fileSurfaceChrome";
import SourceFilePreview from "./ReadOnlySourcePreview";
import { formatJsonText, PAGE_BYTES, readTextPage } from "./readerText";

export default function PagedTextPreview(props: {
  src: string;
  name: string;
  sizeBytes: number;
  wordWrap: boolean;
  formatLines: boolean;
  copyContents: RefObject<(() => Promise<string>) | null>;
  onRetry: () => void;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const messages = useMessages();
  const [page, setPage] = useState(0);
  const last = Math.ceil(props.sizeBytes / PAGE_BYTES) - 1;
  return (
    <>
      <div className="@container flex shrink-0 flex-wrap items-center justify-center gap-0.5 border-b border-border/60 px-1 py-1 text-xs text-muted-foreground tabular-nums">
        <span className="me-auto hidden @xs:inline">
          {formatAttachmentSize(props.sizeBytes, messages, locale)}
        </span>
        <FileSurfaceAction label={gt`First page`} disabled={page === 0} onPress={() => setPage(0)}>
          <ChevronsLeftIcon className="size-3.5" />
        </FileSurfaceAction>
        <FileSurfaceAction
          label={gt`Previous page`}
          disabled={page === 0}
          onPress={() => setPage(page - 1)}
        >
          <ChevronLeftIcon className="size-3.5" />
        </FileSurfaceAction>
        <div className="w-18">
          <Input
            key={page}
            size="compact"
            type="number"
            aria-label={gt`Page number`}
            min={1}
            max={last + 1}
            defaultValue={page + 1}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={(event) => {
              event.currentTarget.value = String(page + 1);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              const value = event.currentTarget.valueAsNumber;
              if (Number.isInteger(value) && value >= 1 && value <= last + 1) setPage(value - 1);
              event.currentTarget.blur();
            }}
          />
        </div>
        <span>/ {last + 1}</span>
        <FileSurfaceAction
          label={gt`Next page`}
          disabled={page === last}
          onPress={() => setPage(page + 1)}
        >
          <ChevronRightIcon className="size-3.5" />
        </FileSurfaceAction>
        <FileSurfaceAction
          label={gt`Last page`}
          disabled={page === last}
          onPress={() => setPage(last)}
        >
          <ChevronsRightIcon className="size-3.5" />
        </FileSurfaceAction>
      </div>
      <TextPage key={page} {...props} page={page} />
    </>
  );
}

function TextPage({
  src,
  sizeBytes,
  page,
  name,
  wordWrap,
  copyContents,
  formatLines,
  onRetry,
}: Parameters<typeof PagedTextPreview>[0] & { page: number }) {
  const gt = useGT();
  const [data, setData] = useState<Awaited<ReturnType<typeof readTextPage>> | "failed" | null>(
    null,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Cancels the asset request when navigating or closing the file.
  useEffect(() => {
    const controller = new AbortController();
    void readTextPage(src, sizeBytes, page, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setData(result);
      },
      () => {
        if (!controller.signal.aborted) setData("failed");
      },
    );
    return () => controller.abort();
  }, [src, sizeBytes, page]);
  useImperativeHandle(
    copyContents,
    () => () =>
      !data || data === "failed"
        ? Promise.reject(new Error(gt`The file is still loading. Try again in a moment.`))
        : Promise.resolve(data.text),
    [data, gt],
  );
  if (data === "failed")
    return <FileSurfaceFailure message={gt`Unable to load file preview.`} onRetry={onRetry} />;
  if (data === null) return <FileSurfaceLoading />;
  const text = formatLines ? formatJsonText(data.text, true) : data.text;
  return (
    <>
      {data.partial && (
        <FileSurfaceNotice>
          <T>A long line continues across pages.</T>
        </FileSurfaceNotice>
      )}
      <SourceFilePreview
        name={formatLines ? "records.json" : name}
        text={text}
        wordWrap={wordWrap}
      />
    </>
  );
}
