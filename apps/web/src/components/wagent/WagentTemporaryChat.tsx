import {
  wagentBtwCommand,
  type WagentBtwAnswer,
  type WagentBtwContext,
  type WagentBtwTarget,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ArrowLeft, MessageSquareDashed, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { randomUUID } from "~/lib/utils";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { ProblemNotice } from "./ProblemNotice";
import { WagentDetailsButton } from "./WagentThreadDetails";
import {
  call,
  refreshCatalog,
  setDraft,
  useWagent,
  type Problem,
  type TemporaryChat,
} from "./store";

export function TemporaryChatHeader({
  side,
  title,
  refresh,
}: {
  side: TemporaryChat;
  title: string;
  refresh: () => void;
}) {
  const gt = useGT();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  const back = () => {
    if (useWagent.getState().side === side) useWagent.setState({ side: null });
  };
  const end = async () => {
    if (busy) return;
    setBusy(true);
    const result = await call({ ...side.parent, op: "btwStop", requestId: side.id });
    setBusy(false);
    if (result.type === "btwSide") {
      back();
      void refreshCatalog(side.parent.connection);
    } else setError(result.type === "error" ? result.code : "uncertain");
  };
  return (
    <WorkspacePageHeader electron data-chat-header>
      <Button
        size="sm"
        variant="ghost-muted"
        className="min-w-0 [-webkit-app-region:no-drag]"
        aria-label={gt`Back to main chat`}
        onClick={back}
      >
        <ArrowLeft />
        <span className="max-w-52 truncate">{title}</span>
      </Button>
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
        <MessageSquareDashed className="size-4 shrink-0" />
        <span className="truncate">
          <T>Temporary chat</T>
        </span>
      </span>
      <div className="flex items-center gap-1 [-webkit-app-region:no-drag]">
        <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Refresh`} onClick={refresh}>
          <RefreshCw />
        </Button>
        <WagentDetailsButton />
        <Button size="sm" variant="ghost-muted" onClick={() => setConfirming(true)}>
          <T>End temporary chat</T>
        </Button>
      </div>
      <Dialog
        open={confirming}
        onOpenChange={(open) => {
          if (!busy) setConfirming(open);
        }}
      >
        <DialogPopup showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>
              <T>End temporary chat?</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                This stops and archives this branch, including queued work. The main chat keeps
                running.
              </T>
            </DialogDescription>
          </DialogHeader>
          {error && (
            <DialogPanel>
              <ProblemNotice code={error} />
            </DialogPanel>
          )}
          <DialogFooter>
            <Button disabled={busy} variant="outline" onClick={() => setConfirming(false)}>
              <T>Cancel</T>
            </Button>
            <Button disabled={busy} variant="destructive" onClick={() => void end()}>
              <T>End temporary chat</T>
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </WorkspacePageHeader>
  );
}

function ClaudeAnswer({
  target,
  answer,
  onAnswer,
}: {
  target: WagentBtwTarget;
  answer: WagentBtwAnswer;
  onAnswer: (value: WagentBtwAnswer) => void;
}) {
  const [failure, setFailure] = useState<{ answer: WagentBtwAnswer; code: Problem } | null>(null);
  const error = failure?.answer === answer ? failure.code : null;
  const [cancelling, setCancelling] = useState(false);
  const running = answer.phase === "running";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Claude answers have no stream. Poll only the selected pending question.
  useEffect(() => {
    if (!running || cancelling || error) return;
    let disposed = false;
    const timer = window.setTimeout(async () => {
      const result = await call({ ...target, op: "btwRead", requestId: answer.requestId });
      if (disposed) return;
      if (result.type === "btwAnswer") onAnswer(result.answer);
      else setFailure({ answer, code: result.type === "error" ? result.code : "invalid" });
    }, 2000);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [answer, running, target, cancelling, error, onAnswer]);
  const cancel = async () => {
    setCancelling(true);
    const result = await call({ ...target, op: "btwStop", requestId: answer.requestId });
    setCancelling(false);
    if (result.type === "btwAnswer") onAnswer(result.answer);
    else setFailure({ answer, code: result.type === "error" ? result.code : "uncertain" });
  };
  return (
    <div className="space-y-2 rounded-lg bg-muted p-3 text-sm wrap-anywhere">
      <p className="font-medium">{answer.question}</p>
      {error && <ProblemNotice code={error} />}
      {running ? (
        <div className="flex items-center gap-2">
          <Spinner />
          <Button size="sm" disabled={cancelling} variant="outline" onClick={() => void cancel()}>
            <T>Cancel question</T>
          </Button>
        </div>
      ) : (
        <p className="whitespace-pre-wrap">
          {answer.phase === "cancelled" ? (
            <T>Cancelled</T>
          ) : (
            answer.error || (!answer.synthetic && answer.answer) || <T>No answer available.</T>
          )}
        </p>
      )}
    </div>
  );
}

export function TemporaryChatDialog({
  target,
  command,
  onClose,
}: {
  target: WagentBtwTarget;
  command: string | undefined;
  onClose: () => void;
}) {
  const gt = useGT();
  const [context, setContext] = useState<WagentBtwContext | null>(null);
  const [answer, setAnswer] = useState<WagentBtwAnswer | null>(null);
  const [error, setError] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(false);
  // A NUL cannot occur in a session ID. Keep unconfirmed writes separate from both composers.
  const key = "\0btw:" + JSON.stringify([target.sessionId, target.generation, target.nativeId]);
  const draft = useWagent((s) => s.drafts.get(key));
  const saved = useWagent((s) => s.drafts.get(key + ":text")?.text);
  // A pending receipt belongs to the original question, even if a different command reopened the dialog.
  const [source] = useState(() => (draft?.requestId ? draft.command : command));
  const [text, setText] = useState(() =>
    draft?.requestId ? draft.text : (source?.replace(wagentBtwCommand, "") ?? saved ?? ""),
  );
  const claude = target.kind === "claude";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refresh the remote directory each time this parent opens its temporary chats
  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    void call({ ...target, op: "btwContext" }).then((result) => {
      if (disposed) return;
      if (result.type === "btwContext") setContext(result.context);
      else setError(result.type === "error" ? result.code : "invalid");
    });
    return () => {
      disposed = true;
      mounted.current = false;
    };
  }, [target]);

  const open = (id: string, viewId: string) => {
    const state = useWagent.getState();
    if (
      mounted.current &&
      state.connection === target.connection &&
      state.selected === target.sessionId
    )
      useWagent.setState({ side: { parent: target, id, viewId } });
  };
  const submit = async (existing?: string) => {
    if (busy || !context) return;
    const requestId = existing ?? draft?.requestId ?? randomUUID();
    const starting = !existing && !draft?.requestId;
    if (starting && !text.trim()) return;
    setBusy(true);
    setError(null);
    const pending = { text, requestId, command: source };
    if (starting) setDraft(key, { ...pending, status: "sending" });
    const result = await call(
      starting
        ? { ...target, op: "btwStart", requestId, text }
        : { ...target, op: "btwRead", requestId },
    );
    setBusy(false);
    const state = useWagent.getState();
    if (state.connection !== target.connection) return;
    if (result.type !== "btwAnswer" && result.type !== "btwSide") {
      const code = result.type === "error" ? result.code : "uncertain";
      if (starting)
        setDraft(key, code === "uncertain" ? { ...pending, status: "uncertain" } : { text: "" });
      setError(code);
      return;
    }
    if (result.type === "btwSide" && (!result.side.viewId || result.side.status !== "running")) {
      setDraft(
        key,
        result.side.status === "starting" ? { ...pending, status: "uncertain" } : { text: "" },
      );
      setError("conflict");
      return;
    }
    if (!existing) {
      setText("");
      setDraft(key, { text: "" });
      if (!source) setDraft(key + ":text", { text: "" });
      if (source && state.drafts.get(target.sessionId)?.text === source)
        setDraft(target.sessionId, { text: "" });
    }
    if (result.type === "btwAnswer") setAnswer(result.answer);
    else if (result.side.viewId) open(result.side.id, result.side.viewId);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogPopup showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>
            <T>Temporary chat</T>
          </DialogTitle>
          <DialogDescription>
            {claude ? (
              <T>Ask Claude a text question without interrupting the main chat.</T>
            ) : (
              <T>
                Starts from the current conversation. Messages stay separate, but both chats can
                change the same files.
              </T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-3">
            {!context && !error && <Spinner />}
            {!claude &&
              context?.sides?.map((side) => (
                <Button
                  className="w-full justify-start"
                  key={side.id}
                  variant="outline"
                  disabled={busy || !side.viewId}
                  onClick={() => {
                    if (side.viewId) open(side.id, side.viewId);
                  }}
                >
                  <MessageSquareDashed />
                  <span className="truncate">
                    {side.displayPreview || side.question || side.id}
                  </span>
                  {side.attention && (
                    <span className="ml-auto text-warning">
                      <T>Needs attention</T>
                    </span>
                  )}
                </Button>
              ))}
            {claude &&
              context?.claudeSideQuestions?.map((q) => (
                <Button
                  className="w-full justify-start"
                  key={q.requestId}
                  variant="outline"
                  disabled={busy}
                  onClick={() => void submit(q.requestId)}
                >
                  <span className="truncate">{q.question}</span>
                  {q.phase === "running" && <Spinner />}
                </Button>
              ))}
            {answer && (
              <ClaudeAnswer
                key={answer.requestId}
                target={target}
                answer={answer}
                onAnswer={(updated) =>
                  setAnswer((previous) => (previous === answer ? updated : previous))
                }
              />
            )}
            <Textarea
              aria-label={gt`Temporary question`}
              placeholder={gt`Temporary question`}
              value={text}
              disabled={busy || !!draft?.requestId}
              onChange={(event) => {
                setText(event.target.value);
                if (!source) setDraft(key + ":text", { text: event.target.value });
              }}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  !draft?.requestId
                ) {
                  event.preventDefault();
                  void submit();
                }
              }}
            />
            {error && <ProblemNotice code={error} />}
            {draft?.status === "uncertain" && error !== "uncertain" && (
              <ProblemNotice code="uncertain" />
            )}
          </div>
        </DialogPanel>
        <DialogFooter>
          {draft?.status === "uncertain" && (
            <Button disabled={busy} variant="outline" onClick={() => setDraft(key, { text: "" })}>
              <T>Edit anyway</T>
            </Button>
          )}
          <Button variant="outline" onClick={onClose} disabled={busy}>
            <T>Close</T>
          </Button>
          <Button
            disabled={!context || busy || !text.trim() || draft?.status === "sending"}
            onClick={() => void submit()}
          >
            {busy && <Spinner />}
            {draft?.requestId ? (
              <T>Check status</T>
            ) : claude ? (
              <T>Ask Claude</T>
            ) : (
              <T>Start temporary chat</T>
            )}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
