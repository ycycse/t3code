import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { WagentApproval, WagentAnswers, WagentUserInput } from "./wagentApprovals.ts";
export * from "./wagentApprovals.ts";

const Id = Schema.NonEmptyString.check(
  Schema.isMaxLength(512),
  Schema.isPattern(/^(?!\.{1,2}$)[^/\x00-\x1f]+$/u),
);
const connection = { connection: Schema.NonEmptyString };
const target = { ...connection, sessionId: Id };
const requestId = Schema.String.check(Schema.isUUID());
export const WagentHarness = Schema.Literals(["codex", "claude", "antigravity", "deepseek"]);
export type WagentHarness = typeof WagentHarness.Type;
const choice = { id: Schema.NonEmptyString, name: Schema.String };
export const WagentSessionOptions = Schema.Struct({
  launchSettingKeys: Schema.optional(Schema.Array(Schema.String)),
  harnesses: Schema.optional(Schema.Array(Schema.String)),
  accounts: Schema.Array(
    Schema.Struct({ ...choice, harness: Schema.String, available: Schema.Boolean }),
  ),
  workspaces: Schema.Array(Schema.Struct(choice)),
  defaultCwd: Schema.String,
  defaultWorkspaceId: Schema.optional(Schema.String),
  defaultAccountId: Schema.optional(Schema.String),
});
export type WagentSessionOptions = typeof WagentSessionOptions.Type;
const field = Schema.NonEmptyString.check(Schema.isMaxLength(4096));
const policies = ["untrusted", "on-request", "never"] as const;
const policy = Schema.Union([
  Schema.String,
  Schema.Struct({ granular: Schema.Record(Schema.String, Schema.Boolean) }),
]);
export const WagentCreation = Schema.Struct({
  harness: WagentHarness,
  cwd: field,
  accountId: field,
  workspaceId: Schema.optional(field),
  name: Schema.optional(field),
  launchSettings: Schema.optional(
    Schema.Struct({
      sandboxMode: Schema.optional(
        Schema.Literals(["workspace-write", "read-only", "danger-full-access", "enabled"]),
      ),
      approvalPolicy: Schema.optional(Schema.Literals(policies)),
      approvalsReviewer: Schema.optional(Schema.Literals(["user", "auto_review"])),
      permissionMode: Schema.optional(
        Schema.Literals(["default", "acceptEdits", "accept-edits", "plan", "dontAsk", "auto"]),
      ),
    }),
  ),
});
export type WagentCreation = typeof WagentCreation.Type;

const nullableSetting = Schema.optional(Schema.NullOr(Schema.String));
const CurrentSettings = Schema.Struct({
  model: nullableSetting,
  effort: nullableSetting,
  effectiveModel: nullableSetting,
  effectiveEffort: nullableSetting,
  mode: nullableSetting,
  serviceTier: nullableSetting,
  permissionProfile: nullableSetting,
  approvalPolicy: Schema.optional(Schema.NullOr(policy)),
  approvalsReviewer: nullableSetting,
});
const harnessChoices = Schema.Array(Schema.Struct({ id: field, label: Schema.String }));
export const WagentRuntimeOptions = Schema.Struct({
  expectedGeneration: field,
  models: Schema.Array(
    Schema.Struct({
      id: field,
      model: field,
      displayName: Schema.String,
      defaultReasoningEffort: Schema.String,
      supportedReasoningEfforts: Schema.Array(Schema.Struct({ id: field })),
      serviceTiers: Schema.optional(Schema.Array(Schema.Struct(choice))),
    }),
  ),
  collaborationModes: Schema.optional(Schema.Array(Schema.Struct(choice))),
  permissionProfiles: Schema.optional(
    Schema.Array(
      Schema.Struct({ id: field, allowed: Schema.Boolean, description: nullableSetting }),
    ),
  ),
  allowedApprovalPolicies: Schema.optional(Schema.NullOr(Schema.Array(policy))),
  availableApprovalReviewers: Schema.optional(Schema.Array(Schema.String)),
  allowedApprovalsReviewers: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
  currentSettings: Schema.optional(CurrentSettings),
  currentSettingsSource: Schema.optional(Schema.String),
  liveSettings: Schema.optional(
    Schema.Struct({ protocol: Schema.Number, thread: Schema.String, turn: Schema.String }),
  ),
});
export type WagentRuntimeOptions = typeof WagentRuntimeOptions.Type;
export function wagentPermissionChoices(options: WagentRuntimeOptions) {
  return {
    permissionProfile: options.permissionProfiles?.filter((p) => p.allowed).map((p) => p.id) ?? [],
    approvalPolicy:
      options.allowedApprovalPolicies === undefined
        ? []
        : policies.filter(
            (p) => !options.allowedApprovalPolicies || options.allowedApprovalPolicies.includes(p),
          ),
    approvalsReviewer:
      options.availableApprovalReviewers?.filter(
        (r) =>
          ["user", "auto_review", "guardian_subagent"].includes(r) &&
          (!options.allowedApprovalsReviewers || options.allowedApprovalsReviewers.includes(r)),
      ) ?? [],
  };
}
export const WagentChange = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("run-settings"),
    settings: Schema.Struct({
      model: Schema.optional(field),
      effort: Schema.optional(field),
      mode: Schema.optional(field),
      permissionProfile: Schema.optional(field),
      approvalPolicy: Schema.optional(Schema.Literals(policies)),
      approvalsReviewer: Schema.optional(field),
      serviceTier: Schema.optional(Schema.NullOr(field)),
    }),
  }),
  Schema.Struct({ kind: Schema.Literals(["set-model", "set-effort"]), value: field }),
  Schema.Struct({
    kind: Schema.Literal("set-permission"),
    value: field,
    previousPermission: field,
  }),
  Schema.Struct({ kind: Schema.Literal("respond"), approval: WagentApproval, choice: field }),
  Schema.Struct({
    kind: Schema.Literal("respond"),
    approval: WagentUserInput,
    answers: WagentAnswers,
  }),
  Schema.Struct({ kind: Schema.Literal("interrupt") }),
]);
export type WagentChange = typeof WagentChange.Type;
const snapshot = { ...target, generation: field, revision: Schema.NonEmptyString };

const processGroup = Schema.Struct({ turnId: Id, groupId: field, revision: field });
export type WagentProcessGroup = typeof processGroup.Type;
export const WAGENT_PROCESS_PAGE_SIZE = 20;
// Only user-facing step summaries cross IPC. Never forward command output or raw diffs.
export const WagentProcessPage = Schema.Struct({
  ...processGroup.fields,
  nodeId: Schema.Literal("wagent-local"),
  sessionId: Id,
  offset: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  total: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  entries: Schema.Array(
    Schema.Union([
      Schema.Struct({ id: Schema.String, kind: Schema.Literal("commentary"), text: Schema.String }),
      Schema.Struct({ id: Schema.String, kind: Schema.Literal("command"), command: Schema.String }),
      Schema.Struct({
        id: Schema.String,
        kind: Schema.Literal("fileChange"),
        changes: Schema.Array(Schema.Struct({ path: Schema.String })),
      }),
      Schema.Struct({ id: Schema.String, kind: Schema.Literal("tool"), name: Schema.String }),
      Schema.Struct({
        id: Schema.String,
        kind: Schema.Literal("subagent"),
        name: Schema.NullOr(Schema.String),
      }),
      Schema.Struct({ id: Schema.String, kind: Schema.Literal("image"), path: Schema.String }),
      Schema.Struct({ id: Schema.String, kind: Schema.Literal("compaction") }),
    ]),
  ).check(Schema.isMaxLength(WAGENT_PROCESS_PAGE_SIZE)),
});
export type WagentProcessPage = typeof WagentProcessPage.Type;

const sideId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,128}$/u));
const sideTarget = {
  ...target,
  generation: Id,
  nativeId: field,
  kind: Schema.Literals(["codex", "claude"]),
};
const WagentBtwTarget = Schema.Struct(sideTarget);
export type WagentBtwTarget = typeof WagentBtwTarget.Type;
const WagentBtwRequest = Schema.Union([
  Schema.Struct({ op: Schema.Literal("btwContext"), ...sideTarget }),
  Schema.Struct({
    op: Schema.Literal("btwStart"),
    ...sideTarget,
    requestId,
    text: Schema.NonEmptyString,
  }),
  Schema.Struct({ op: Schema.Literals(["btwStop", "btwRead"]), ...sideTarget, requestId: sideId }),
]);
export type WagentBtwRequest = typeof WagentBtwRequest.Type;

export const WagentBtwSide = Schema.Struct({
  id: sideId,
  sessionId: Id,
  viewId: Schema.optional(Id),
  question: Schema.String,
  displayPreview: Schema.optional(Schema.String),
  attention: Schema.optional(Schema.Boolean),
  clientMessageId: Schema.optional(sideId),
  status: Schema.Literals(["starting", "running", "completed", "interrupted", "failed"]),
});
const question = {
  requestId,
  phase: Schema.Literals(["running", "completed", "failed", "cancelled", "unknown"]),
  question: Schema.String,
};
export const WagentBtwAnswer = Schema.Struct({
  ...question,
  parentKey: Id,
  generation: Id,
  nativeSessionId: field,
  answer: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  synthetic: Schema.optional(Schema.Boolean),
});
export type WagentBtwAnswer = typeof WagentBtwAnswer.Type;
export const WagentBtwContext = Schema.Struct({
  id: Id,
  wagentShared: Schema.Struct({ available: Schema.Boolean, generation: Id }),
  wagentKind: Schema.optional(Schema.String),
  wagentNativeSessionId: Schema.optional(Schema.String),
  sides: Schema.optional(Schema.Array(WagentBtwSide)),
  claudeSideQuestions: Schema.optional(Schema.Array(Schema.Struct(question))),
});
export type WagentBtwContext = typeof WagentBtwContext.Type;
const explorerPath = field.check(Schema.isPattern(/^\/[^\0]*$/u));
const explorerTarget = { ...target, path: explorerPath };
const version = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u));
const byteOffset = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const WagentDirectory = Schema.Struct({
  entries: Schema.Array(
    Schema.Struct({
      name: field.check(Schema.isPattern(/^(?!\.{1,2}$)[^/\0]+$/u)),
      kind: Schema.Literals(["file", "directory", "symlink", "other"]),
    }),
  ).check(Schema.isMaxLength(256)),
  nextCursor: Schema.NullOr(field),
  previousCursor: Schema.NullOr(field),
});
export const WagentFile = Schema.Struct({ size: byteOffset, version });
export const WAGENT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export const WAGENT_IMAGE_COUNT = 8;
const WagentImage = Schema.Struct({
  name: Schema.NonEmptyString.check(
    Schema.isMaxLength(255),
    Schema.isPattern(/^[^/\\\x00-\x1f]+$/u),
  ),
  mimeType: Schema.Literals(WAGENT_IMAGE_TYPES),
  dataBase64: Schema.NonEmptyString.check(
    Schema.isMaxLength(4 * Math.ceil((40 * 1024 * 1024) / 3)),
  ),
});
export type WagentImage = typeof WagentImage.Type;

export const WagentRequest = Schema.Union([
  Schema.Struct({
    op: Schema.Literal("archive"),
    ...target,
    requestId,
    archived: Schema.Boolean,
    nativeId: Schema.optional(Schema.NullOr(field)),
  }),
  Schema.Struct({
    op: Schema.Literal("listFiles"),
    ...explorerTarget,
    cursor: Schema.optional(field),
    includeHidden: Schema.Boolean,
  }),
  Schema.Struct({ op: Schema.Literal("fileInfo"), ...explorerTarget }),
  Schema.Struct({
    op: Schema.Literal("fileRange"),
    ...explorerTarget,
    version,
    offset: byteOffset,
    length: Schema.Int.check(
      Schema.isGreaterThanOrEqualTo(1),
      Schema.isLessThanOrEqualTo(1024 * 1024),
    ),
  }),
  WagentBtwRequest,
  Schema.Struct({ op: Schema.Literal("restore") }),
  Schema.Struct({
    op: Schema.Literal("login"),
    origin: Schema.String,
    username: Schema.String,
    password: Schema.String,
    remember: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({ op: Schema.Literals(["catalog", "logout", "unwatch"]), ...connection }),
  Schema.Struct({
    op: Schema.Literal("options"),
    ...connection,
    harness: WagentHarness,
    source: Schema.optional(Id),
  }),
  Schema.Struct({ op: Schema.Literal("create"), ...connection, requestId, params: WagentCreation }),
  Schema.Struct({ op: Schema.Literal("creationStatus"), ...connection, requestId }),
  Schema.Struct({ op: Schema.Literal("detail"), ...target }),
  Schema.Struct({
    op: Schema.Literal("process"),
    ...target,
    ...processGroup.fields,
    page: Schema.Union([
      Schema.Literal("latestCommentary"),
      Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 999999999 })),
    ]),
  }),
  Schema.Struct({ op: Schema.Literal("openWeb"), ...connection, sessionId: Schema.optional(Id) }),
  Schema.Struct({ op: Schema.Literal("runtime"), ...target, generation: field, nativeId: field }),
  Schema.Struct({
    op: Schema.Literal("control"),
    ...snapshot,
    nativeId: field,
    turnId: Schema.NullOr(field),
    requestId,
    change: WagentChange,
  }),
  Schema.Struct({
    op: Schema.Literal("history"),
    ...target,
    cursor: Schema.NonEmptyString.check(Schema.isMaxLength(4096)),
  }),
  Schema.Struct({
    op: Schema.Literal("watch"),
    ...target,
    generation: Schema.NonEmptyString,
    busy: Schema.Boolean,
  }),
  Schema.Struct({
    op: Schema.Literal("send"),
    ...snapshot,
    followUp: Schema.optional(
      Schema.Struct({ action: Schema.Literals(["queue", "steer", "supplement"]), turnId: field }),
    ),
    nativeId: Schema.NullOr(Schema.String),
    text: Schema.String,
    attachments: Schema.optional(
      Schema.Array(WagentImage).check(Schema.isMaxLength(WAGENT_IMAGE_COUNT)),
    ),
    clientMessageId: requestId,
  }),
]);
export type WagentRequest = typeof WagentRequest.Type;

// Companion timestamps for quota windows are always epoch seconds. A malformed
// optional snapshot from a different Companion version must not hide the chat.
const quotaWindow = {
  status: Schema.String,
  remainingPercent: Schema.NullOr(Schema.Number),
  resetsAt: Schema.NullOr(Schema.Number),
};
const quota = Schema.optional(
  Schema.NullOr(
    Schema.Struct({
      ...quotaWindow,
      period: nullableSetting,
      resetState: Schema.optional(Schema.String),
      freshUntil: Schema.optional(Schema.NullOr(Schema.Number)),
      stale: Schema.Boolean,
      refreshFailed: Schema.Boolean,
      identityUnverified: Schema.optional(Schema.Boolean),
      scope: Schema.optional(Schema.String),
      groups: Schema.optional(
        Schema.Array(
          Schema.Struct({
            ...quotaWindow,
            modelGroup: Schema.String,
            period: nullableSetting,
          }),
        ),
      ),
    }),
  ).pipe(Schema.catchDecoding(() => Effect.succeedSome(null))),
);

const sessionInfo = {
  createdAt: Schema.optional(Schema.Number),
  updatedAt: Schema.optional(Schema.Number),
  wagentKind: Schema.optional(Schema.String),
  wagentRuntime: Schema.optional(
    Schema.Struct({
      accountName: nullableSetting,
      accountSource: nullableSetting,
      weeklyQuota: quota,
      sessionQuota: quota,
      model: Schema.optional(Schema.String),
      effort: Schema.optional(Schema.String),
    }),
  ),
};

export const WagentCatalog = Schema.Struct({
  wagentWorkspaces: Schema.optional(
    Schema.Array(
      Schema.Struct({
        ...choice,
        nodeId: Schema.optional(Schema.String),
        default: Schema.optional(Schema.Boolean),
      }),
    ),
  ),
  projects: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      path: Schema.String,
      sessions: Schema.Array(
        Schema.Struct({
          id: Id,
          title: Schema.String,
          archived: Schema.Boolean,
          wagentNativeSessionId: Schema.optional(Schema.NullOr(Schema.String)),
          ...sessionInfo,
          wagentWorkspaceId: nullableSetting,
          wagentWorkspace: nullableSetting,
          wagentBtwAttention: Schema.optional(Schema.Boolean),
          wagentUnread: Schema.optional(Schema.Boolean),
          wagentWorking: Schema.optional(Schema.Boolean),
          wagentAttention: Schema.optional(Schema.Boolean),
        }),
      ),
    }),
  ),
});
export type WagentCatalog = typeof WagentCatalog.Type;
export const WagentCreated = Schema.Struct({
  sessionId: Id,
  status: Schema.Literals(["created", "starting", "stopped", "completed", "existing"]),
});
const Turns = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    status: Schema.String,
    startedAt: Schema.optional(Schema.NullOr(Schema.Number)),
    completedAt: Schema.optional(Schema.NullOr(Schema.Number)),
    timeline: Schema.Array(
      Schema.Union([
        Schema.Struct({
          kind: Schema.Literals(["user", "assistant"]),
          id: Schema.String,
          message: Schema.Struct({
            text: Schema.String,
            clientId: Schema.optional(Schema.String),
            attachments: Schema.optional(
              Schema.Array(
                Schema.Struct({ type: Schema.String, name: Schema.optional(Schema.String) }),
              ),
            ),
          }),
        }),
        Schema.Struct({
          kind: Schema.Literal("process"),
          id: Schema.String,
          summary: Schema.Struct({
            count: Schema.Number,
            revision: Schema.optional(Schema.String),
            kinds: Schema.optional(Schema.Array(Schema.String)),
          }),
        }),
      ]),
    ),
    errorMessage: Schema.optional(Schema.NullOr(Schema.String)),
    currentStep: Schema.optional(
      Schema.Struct({
        commentary: Schema.NullOr(Schema.String),
        command: Schema.NullOr(Schema.String),
      }),
    ),
    deferredContent: Schema.optional(Schema.Struct({ message: Schema.String })),
  }),
);
const History = {
  olderCursor: Schema.NullOr(Schema.String),
  sourceRevision: Schema.String,
};
export const WagentHistory = Schema.Struct({ ...History, turns: Turns });
export type WagentHistory = typeof WagentHistory.Type;
export const WagentDetail = Schema.Struct({
  wagentBtw: Schema.optional(Schema.Struct({ parentId: Id, id: sideId })),
  id: Id,
  title: Schema.String,
  revision: Schema.String,
  turns: Turns,
  ...sessionInfo,
  wagentCapabilities: Schema.optional(Schema.Array(Schema.String)),
  wagentContextRemaining: Schema.optional(Schema.Number),
  wagentModelState: Schema.optional(
    Schema.Struct({ currentModelId: nullableSetting, availableModels: harnessChoices }),
  ),
  wagentEffortState: Schema.optional(
    Schema.Struct({ currentEffort: nullableSetting, availableEfforts: harnessChoices }),
  ),
  wagentPermissionState: Schema.optional(
    Schema.Struct({ currentPermission: nullableSetting, availablePermissions: harnessChoices }),
  ),
  wagentNativeSessionId: Schema.optional(Schema.NullOr(Schema.String)),
  wagentHistory: Schema.optional(Schema.Struct(History)),
  wagentShared: Schema.optional(
    Schema.Struct({
      accountName: nullableSetting,
      available: Schema.Boolean,
      generation: Schema.String,
      reason: Schema.optional(Schema.String),
    }),
  ),
  interaction: Schema.optional(
    Schema.Struct({
      writable: Schema.Boolean,
      state: Schema.String,
      activeTurnId: Schema.optional(Schema.NullOr(Schema.String)),
      settings: Schema.optional(CurrentSettings),
      operation: Schema.optional(Schema.String),
      canSteer: Schema.optional(Schema.Boolean),
      canSteerOriginalTurn: Schema.optional(Schema.Boolean),
      canSupplement: Schema.optional(Schema.Boolean),
      canStartFirstTurn: Schema.optional(Schema.Boolean),
      reason: Schema.optional(Schema.String),
      pending: Schema.Array(
        Schema.Union([
          WagentApproval,
          WagentUserInput,
          Schema.Struct({ id: Schema.optional(Schema.String) }),
        ]),
      ),
      queue: Schema.optional(Schema.Array(Schema.Struct({}))),
      pendingInputs: Schema.optional(Schema.Array(Schema.Struct({}))),
    }),
  ),
});
export type WagentDetail = typeof WagentDetail.Type;

export function wagentIsCodex(detail: WagentDetail) {
  return !detail.wagentKind || detail.wagentKind === "codex";
}

// Native harnesses accept images on idle sends only. Codex also accepts
// inline images in queue and steer operations.
export function wagentImageLimit(detail: WagentDetail) {
  if (wagentIsCodex(detail)) return 40 * 1024 * 1024;
  return detail.wagentCapabilities?.includes("image") ? 5 * 1024 * 1024 : 0;
}

export const wagentBtwCommand = /^\s*\/(?:btw|side)(?:\s+|$)/iu;

export function wagentBtwTarget(connection: string, detail: WagentDetail): WagentBtwTarget | null {
  const { wagentShared: shared, wagentNativeSessionId: nativeId } = detail;
  if (
    detail.wagentBtw ||
    detail.id.startsWith("btw:") ||
    !shared?.available ||
    !shared.generation ||
    !nativeId
  )
    return null;
  const target = { connection, sessionId: detail.id, generation: shared.generation, nativeId };
  if (wagentIsCodex(detail)) return { ...target, kind: "codex" };
  if (detail.wagentKind === "claude" && detail.wagentCapabilities?.includes("claude-side-question"))
    return { ...target, kind: "claude" };
  return null;
}

export function wagentActions(detail: WagentDetail) {
  const state = detail.interaction;
  const codex = wagentIsCodex(detail);
  const offers = (name: string) => codex || detail.wagentCapabilities?.includes(name) === true;
  const available = Boolean(
    detail.wagentShared?.available &&
    detail.wagentShared.generation &&
    detail.wagentNativeSessionId &&
    detail.revision &&
    state &&
    state.state !== "readOnly",
  );
  const active = available && Boolean(state?.activeTurnId);
  const turn = active && (!state?.operation || state.operation === "turn");
  const idle =
    available &&
    !codex &&
    state?.state === "idle" &&
    state.writable &&
    !state.activeTurnId &&
    !state.pending.length &&
    !state.queue?.length &&
    !state.pendingInputs?.length;
  return {
    runtime: available && codex,
    respond: available && offers("respond"),
    permission:
      idle &&
      offers("set-permission") &&
      Boolean(
        detail.wagentPermissionState?.currentPermission &&
        detail.wagentPermissionState.availablePermissions.length,
      ),
    model: idle && offers("set-model") && Boolean(detail.wagentModelState?.availableModels.length),
    effort:
      idle && offers("set-effort") && Boolean(detail.wagentEffortState?.availableEfforts.length),
    interrupt: active && offers("interrupt"),
    queue: turn && offers("queue"),
    supplement:
      turn &&
      detail.wagentKind === "claude" &&
      offers("supplement") &&
      state?.state === "running" &&
      state.canSupplement === true,
    steer:
      turn &&
      offers("steer") &&
      (detail.wagentKind === "deepseek" ? state?.canSteerOriginalTurn : state?.canSteer) === true,
  };
}

export function wagentCanReview(detail: WagentDetail, item: WagentApproval | WagentUserInput) {
  if (
    !wagentActions(detail).respond ||
    detail.interaction?.pending.filter((p) => p.id === item.id).length !== 1
  )
    return false;
  if (item.kind === "userInput") {
    if (
      !item.questions.length ||
      new Set(item.questions.map((q) => q.id)).size !== item.questions.length ||
      item.questions.some(
        (q) => q.options && new Set(q.options.map((o) => o.label)).size !== q.options.length,
      )
    )
      return false;
    if (
      !item.isBlocking &&
      wagentIsCodex(detail) &&
      item.threadId === detail.wagentNativeSessionId &&
      !detail.interaction?.activeTurnId &&
      detail.interaction?.writable
    )
      return true;
  }
  if (item.threadId !== detail.wagentNativeSessionId) return wagentIsCodex(detail);
  return item.turnId ? item.turnId === detail.interaction?.activeTurnId : wagentIsCodex(detail);
}

// Answers are in the displayed order. Bind them to the freshly verified question ids only here.
export function wagentQuestionResponse(
  detail: WagentDetail,
  item: WagentUserInput,
  answers: WagentAnswers,
) {
  const questions = item.questions;
  const ids = questions.map((q) => q.id);
  if (!questions.length || new Set(ids).size !== ids.length) return null;
  if (answers === "skip") {
    if (wagentIsCodex(detail)) {
      // An async skip must never start a new turn or retire unrelated questions.
      if (
        !item.isBlocking &&
        (!detail.interaction?.canSteer ||
          !item.turnId ||
          detail.interaction.activeTurnId !== item.turnId)
      )
        return null;
      return { intent: "skip", questionIds: ids };
    }
    return questions.every((q) => q.canSkip)
      ? { answers: Object.fromEntries(ids.map((id) => [id, []])) }
      : null;
  }
  if (answers.length !== questions.length) return null;
  for (const [i, q] of questions.entries()) {
    const values = answers[i];
    if (
      !values?.length ||
      (!q.multiSelect && values.length !== 1) ||
      new Set(values).size !== values.length ||
      values.some((value) => !value.trim())
    )
      return null;
    const other = values.filter((value) => !q.options?.some((o) => o.label === value));
    if (other.length > 1 || (other.length && q.options?.length && !q.isOther)) return null;
  }
  return { answers: Object.fromEntries(ids.map((id, i) => [id, answers[i]])) };
}

export function wagentLiveSettings(options: WagentRuntimeOptions) {
  return (
    options.liveSettings?.protocol === 1 &&
    ["unknown", "supported"].includes(options.liveSettings.thread)
  );
}

export function wagentCanSend(detail: WagentDetail): boolean {
  const state = detail.interaction;
  if (
    !detail.wagentShared?.generation ||
    !detail.revision ||
    !state ||
    state.activeTurnId ||
    state.pending.length ||
    state.queue?.length ||
    state.pendingInputs?.length
  )
    return false;
  if (
    detail.wagentKind &&
    detail.wagentKind !== "codex" &&
    !detail.wagentCapabilities?.includes("send")
  )
    return false;
  return (
    state.canStartFirstTurn === true ||
    (detail.wagentShared.available && state.state === "idle" && state.writable)
  );
}

export const WagentErrorCode = Schema.Literals([
  "address",
  "credentials",
  "expired",
  "unavailable",
  "conflict",
  "uncertain",
  "rejected",
  "invalid",
  "directory",
  "account",
  "createUnknown",
  "controlUnknown",
]);

export const WagentResponse = Schema.Union([
  Schema.Struct({ type: Schema.Literal("filesUnsupported") }),
  Schema.Struct({ type: Schema.Literal("directory"), page: WagentDirectory }),
  Schema.Struct({ type: Schema.Literal("fileInfo"), file: WagentFile }),
  Schema.Struct({
    type: Schema.Literal("fileRange"),
    base64: Schema.String.check(Schema.isMaxLength(1398104)),
  }),
  Schema.Struct({ type: Schema.Literal("btwContext"), context: WagentBtwContext }),
  Schema.Struct({ type: Schema.Literal("btwSide"), side: WagentBtwSide }),
  Schema.Struct({ type: Schema.Literal("btwAnswer"), answer: WagentBtwAnswer }),
  Schema.Struct({
    type: Schema.Literal("connected"),
    ...connection,
    origin: Schema.String,
    username: Schema.optional(Schema.String),
    rememberFailed: Schema.optional(Schema.Boolean),
    catalog: WagentCatalog,
  }),
  Schema.Struct({ type: Schema.Literal("catalog"), catalog: WagentCatalog }),
  Schema.Struct({ type: Schema.Literal("options"), options: WagentSessionOptions }),
  Schema.Struct({ type: Schema.Literal("created"), ...WagentCreated.fields }),
  Schema.Struct({ type: Schema.Literal("detail"), detail: WagentDetail }),
  Schema.Struct({ type: Schema.Literal("process"), page: WagentProcessPage }),
  Schema.Struct({ type: Schema.Literal("webOpened") }),
  Schema.Struct({ type: Schema.Literal("runtime"), options: WagentRuntimeOptions }),
  Schema.Struct({
    type: Schema.Literal("controlled"),
    result: Schema.Literals([
      "applied",
      "nextTurn",
      "modeNextTurn",
      "interrupted",
      "resolved",
      "permissionsNextTurn",
    ]),
  }),
  Schema.Struct({ type: Schema.Literal("queued"), id: field }),
  Schema.Struct({ type: Schema.Literal("history"), history: WagentHistory }),
  Schema.Struct({ type: Schema.Literal("sent"), turnId: Schema.NonEmptyString }),
  Schema.Struct({ type: Schema.Literals(["changed", "timeout", "closed", "archiveUpdated"]) }),
  Schema.Struct({
    type: Schema.Literal("error"),
    code: WagentErrorCode,
  }),
]);
export type WagentResponse = typeof WagentResponse.Type;
