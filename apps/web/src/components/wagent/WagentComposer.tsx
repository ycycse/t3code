import { useAtomValue } from "@effect/atom-react";
import {
  wagentActions,
  WAGENT_IMAGE_TYPES,
  wagentImageLimit,
  wagentIsCodex,
  wagentBtwCommand,
  wagentCanSend,
  type WagentChange,
  type WagentDetail,
} from "@t3tools/contracts";
import { ChevronDown, Paperclip, PanelsTopLeft, ShieldCheck } from "lucide-react";
import { isMacPlatform } from "~/lib/utils";
import { T, useGT } from "gt-react";
import { useRef, useState } from "react";
import { composerSubmissionIntentForKey } from "../../composer-logic";
import { useClientSettings } from "../../hooks/useSettings";
import { primaryServerKeybindingsAtom } from "../../state/server";
import {
  ComposerPromptEditorTiptap,
  type ComposerPromptEditorHandle,
} from "../ComposerPromptEditorTiptap";
import { EMPTY_COMPOSER_CONTEXT_RECORDS } from "../composerContextPresentation";
import { ComposerPrimaryActions } from "../chat/ComposerPrimaryActions";
import { ComposerSurface, composerMainSurfaceClassName } from "../chat/ComposerSurface";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ProblemNotice } from "./ProblemNotice";
import { wagentModelSummary, type WagentRow } from "./adapter";
import { call, controlSession, sendDraft, setDraft, useWagent, type Problem } from "./store";
import { WagentImages, useWagentImages } from "./WagentImages";
import { WagentApprovals } from "./WagentApprovals";
import { usePermissionLabel } from "./WagentPermissions";
import { WagentSettingsDialog } from "./WagentSettingsDialog";

const ignore = () => {};
const skills: readonly never[] = [];

export function WagentComposer({
  connection,
  detail,
  row,
  scrollToEnd,
  refresh,
  problem,
  onTemporary,
}: {
  connection: string;
  detail: WagentDetail;
  row: WagentRow;
  scrollToEnd: () => void;
  refresh: () => void;
  problem: Problem | null;
  onTemporary: ((command: string) => void) | undefined;
}) {
  const gt = useGT();
  const editorRef = useRef<ComposerPromptEditorHandle>(null);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const sendShortcut = useClientSettings((s) => s.sendShortcut);
  const richTextEnabled = useClientSettings((s) => s.composerRichTextEnabled);
  const draft = useWagent((s) => s.drafts.get(detail.id));
  const prompt = draft?.text ?? "";
  const [cursor, setCursor] = useState(prompt.length);
  const [settings, setSettings] = useState<{ detail: WagentDetail; permissions: boolean } | null>(
    null,
  );
  const permissionLabel = usePermissionLabel();
  const [busy, setBusy] = useState(false);
  const [controlError, setControlError] = useState<Problem | null>(null);
  const [notice, setNotice] = useState("");
  const actions = wagentActions(detail);
  const turnId = detail.interaction?.activeTurnId;
  const canFollowUp = actions.steer || actions.supplement;
  const asking = wagentBtwCommand.test(prompt);
  const writable = !problem && (asking || wagentCanSend(detail) || actions.queue || canFollowUp);
  const images = draft?.images ?? [];
  const limit = wagentImageLimit(detail);
  const imageInput = useRef<HTMLInputElement>(null);
  const upload = useWagentImages(connection, detail.id, limit);
  const blocked = images.length > 0 && (asking || !limit || (turnId && !wagentIsCodex(detail)));
  const canSend =
    writable &&
    (prompt.trim().length > 0 || images.length > 0) &&
    !draft?.status &&
    !busy &&
    !blocked &&
    !upload.error &&
    !upload.reading;
  const { provider, current, model, effort } = wagentModelSummary(detail, row);
  const permission = current?.permissionProfile ?? detail.wagentPermissionState?.currentPermission;
  const remaining = detail.wagentContextRemaining;
  const queued = detail.interaction?.queue?.length ?? 0;
  const pending = Boolean(
    detail.interaction?.pending.length || detail.interaction?.pendingInputs?.length,
  );
  const openWeb = async () => {
    setSettings(null);
    const result = await call({ op: "openWeb", connection, sessionId: detail.id });
    setControlError(result.type === "error" ? result.code : null);
  };
  const apply = async (change: WagentChange) => {
    if (busy) return false;
    setBusy(true);
    setControlError(null);
    setNotice("");
    const result = await controlSession(connection, settings?.detail ?? detail, change);
    setBusy(false);
    setSettings(null);
    if (result.type === "controlled") {
      if (result.result === "nextTurn") setNotice(gt`Saved for the next turn.`);
      else if (result.result === "modeNextTurn")
        setNotice(gt`Settings updated. The mode changes next turn.`);
      else if (result.result === "permissionsNextTurn")
        setNotice(gt`Reviewer updated. Sandbox and policy changes start next turn.`);
      else if (result.result === "applied") setNotice(gt`Settings updated`);
    } else setControlError(result.type === "error" ? result.code : "controlUnknown");
    refresh();
    return (
      result.type === "controlled" || (result.type === "error" && result.code === "controlUnknown")
    );
  };
  const send = async (queue = false) => {
    if (!canSend) return;
    if (asking) {
      if (onTemporary) onTemporary(prompt);
      else setNotice(gt`Temporary chat is unavailable in this session.`);
      return;
    }
    setNotice("");
    scrollToEnd();
    const action = queue || !canFollowUp ? "queue" : actions.supplement ? "supplement" : "steer";
    const result = await sendDraft(connection, detail, turnId ? action : undefined);
    if (result?.type === "sent" && turnId && result.turnId !== turnId)
      setNotice(gt`Claude accepted this message in a new turn.`);
    refresh();
  };
  return (
    <div className="chat-composer-lane shrink-0 pt-2 pb-4 sm:pb-5 @max-md/wagent-chat:px-3">
      <div className="chat-content-lane space-y-2">
        {problem && <ProblemNotice code={problem} />}
        {controlError && <ProblemNotice code={controlError} />}
        {notice && (
          <div role="status" className="px-1 text-xs text-muted-foreground">
            {notice}
          </div>
        )}
        {settings && (
          <WagentSettingsDialog
            connection={connection}
            detail={settings.detail}
            permissions={settings.permissions}
            busy={busy}
            onClose={() => setSettings(null)}
            onWeb={() => void openWeb()}
            onSave={(change) => void apply(change)}
          />
        )}
        {pending && (
          <WagentApprovals
            detail={detail}
            disabled={busy || !!problem || !!settings}
            onRespond={apply}
            onWeb={() => void openWeb()}
          />
        )}
        {queued > 0 && (
          <Button variant="outline" size="sm" onClick={() => void openWeb()}>
            <PanelsTopLeft />
            {gt`Queued messages`} {queued}
          </Button>
        )}
        {(blocked || upload.error) && (
          <div className="px-1 text-xs text-warning" role="alert">
            {blocked
              ? asking || !limit
                ? gt`Images are unavailable in this session.`
                : gt`Wait for this turn to finish before sending images.`
              : upload.error}
            {upload.error && (
              <Button size="compact" variant="ghost" onClick={upload.clear}>{gt`Dismiss`}</Button>
            )}
          </div>
        )}
        {draft?.error && <ProblemNotice code={draft.error} />}
        {draft?.status === "uncertain" && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setDraft(detail.id, { text: prompt, images })}
          >
            <T>I reviewed the conversation</T>
          </Button>
        )}
        {(!writable || turnId) && !problem && !pending && (
          <div role="status" className="px-1 text-xs text-muted-foreground">
            {actions.supplement
              ? gt`Claude may handle new input in this turn or the next.`
              : detail.interaction?.reason ||
                detail.wagentShared?.reason ||
                (detail.interaction?.state === "waiting"
                  ? gt`Waiting for input`
                  : detail.interaction?.state === "running"
                    ? gt`Working…`
                    : gt`Read-only`)}
          </div>
        )}
        <ComposerSurface.Shell>
          <ComposerSurface.Host>
            <form
              className={composerMainSurfaceClassName()}
              onDragOverCapture={(event) => {
                if (event.dataTransfer.types.includes("Files")) event.preventDefault();
              }}
              onDropCapture={(event) => {
                if (!event.dataTransfer.files.length) return;
                event.preventDefault();
                event.stopPropagation();
                void upload.attach(event.dataTransfer.files);
              }}
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
            >
              <div data-chat-composer-body="true" className="relative px-4 pt-3.5 pb-2 sm:pt-4">
                <input
                  ref={imageInput}
                  type="file"
                  accept={WAGENT_IMAGE_TYPES.join(",")}
                  hidden
                  multiple
                  onChange={(e) => {
                    if (e.target.files) void upload.attach(e.target.files);
                    e.target.value = "";
                  }}
                />
                {images.length > 0 && (
                  <WagentImages
                    images={images}
                    remove={
                      draft?.status || upload.reading
                        ? undefined
                        : (index) =>
                            setDraft(detail.id, {
                              text: prompt,
                              images: images.filter((_, i) => i !== index),
                            })
                    }
                  />
                )}
                <ComposerPromptEditorTiptap
                  editorRef={editorRef}
                  ariaLabel={gt`Message`}
                  placeholder={gt`Message`}
                  value={prompt}
                  cursor={Math.min(prompt.length, cursor)}
                  contextRecords={EMPTY_COMPOSER_CONTEXT_RECORDS}
                  skills={skills}
                  richTextEnabled={richTextEnabled}
                  disabled={Boolean(draft?.status)}
                  onChange={(text, nextCursor, _expanded, _adjacent, _ids, textChanged) => {
                    setCursor(nextCursor);
                    if (textChanged && !useWagent.getState().drafts.get(detail.id)?.status)
                      setDraft(detail.id, {
                        text,
                        images: useWagent.getState().drafts.get(detail.id)?.images,
                      });
                  }}
                  onCommandKeyDown={(key, event, list) => {
                    if (key !== "Enter" || (list && !event.metaKey && !event.ctrlKey)) return false;
                    const intent = composerSubmissionIntentForKey({
                      event,
                      keybindings,
                      context: {},
                      sendShortcut,
                      prompt,
                      isSoftwareKeyboardOpen: false,
                      isDraftThread: false,
                      isRunning: Boolean(turnId),
                    });
                    if (intent !== "foreground" && !(intent === "alternate" && actions.queue))
                      return false;
                    void send(intent === "alternate");
                    return true;
                  }}
                  onPaste={(event) => {
                    if (!event.clipboardData.files.length) return;
                    event.preventDefault();
                    event.stopPropagation();
                    void upload.attach(event.clipboardData.files);
                  }}
                />
              </div>
              <div className="@container/composer flex min-w-0 items-center justify-between gap-2 px-2.5 pb-2.5">
                <div className="flex min-w-0 items-center gap-2 px-1.5 text-xs text-muted-foreground @max-xs/composer:gap-0 @max-xs/composer:px-0">
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={gt`Attach images`}
                    title={limit ? gt`Attach images` : gt`Images are unavailable in this session.`}
                    disabled={!limit || upload.reading || !!draft?.status || !!problem}
                    onClick={() => imageInput.current?.click()}
                  >
                    <Paperclip />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost-muted"
                    aria-label={gt`Model and reasoning`}
                    disabled={busy || Boolean(draft?.status || problem)}
                    className="min-w-0 shrink"
                    onClick={() => setSettings({ detail, permissions: false })}
                  >
                    <ProviderInstanceIcon
                      driverKind={provider.driverKind}
                      displayName={provider.displayName}
                      iconClassName="size-4 shrink-0"
                    />
                    <span className="truncate font-medium text-foreground">
                      {model || provider.displayName}
                    </span>
                    {effort && (
                      <span className="hidden truncate @sm/composer:inline">{effort}</span>
                    )}
                    {current?.mode && current.mode !== "default" && (
                      <span className="hidden @md/composer:inline">{current.mode}</span>
                    )}
                    {current?.serviceTier && (
                      <span className="hidden @md/composer:inline">{current.serviceTier}</span>
                    )}
                    <ChevronDown className="size-3" />
                  </Button>
                  {(actions.runtime ||
                    detail.wagentPermissionState ||
                    detail.wagentCapabilities?.includes("set-permission")) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost-muted"
                      aria-label={gt`Permissions`}
                      title={gt`Permissions`}
                      disabled={busy || Boolean(draft?.status || problem)}
                      onClick={() => setSettings({ detail, permissions: true })}
                    >
                      <ShieldCheck className="size-4" />
                      <span className="hidden max-w-32 truncate @md/composer:inline">
                        {permission ? permissionLabel(permission) : gt`Permissions`}
                      </span>
                    </Button>
                  )}
                  {remaining !== undefined && (
                    <Tooltip>
                      <TooltipTrigger render={<span />}>{Math.round(remaining)}%</TooltipTrigger>
                      <TooltipPopup>{gt`Context remaining`}</TooltipPopup>
                    </Tooltip>
                  )}
                </div>
                <ComposerPrimaryActions
                  compact={false}
                  canOperateThread={!problem && !busy && (writable || actions.interrupt)}
                  pendingAction={null}
                  isRunning={!asking && (actions.queue || canFollowUp)}
                  runId={turnId ?? null}
                  canInterrupt={actions.interrupt && draft?.status !== "sending"}
                  canSteer={canFollowUp}
                  followUpBehavior="steer"
                  onSubmitMessage={(event) => {
                    if (!turnId) return;
                    event.preventDefault();
                    void send(
                      actions.queue &&
                        (isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey),
                    );
                  }}
                  isSendBusy={draft?.status === "sending"}
                  sendDisabledReason={null}
                  isEnvironmentUnavailable={false}
                  isPreparingWorktree={false}
                  hasSendableContent={canSend}
                  hideCompactToggle
                  preserveComposerFocusOnPointerDown
                  onPreviousPendingQuestion={ignore}
                  onInterrupt={() => void apply({ kind: "interrupt" })}
                />
              </div>
            </form>
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      </div>
    </div>
  );
}
