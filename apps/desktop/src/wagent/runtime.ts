import {
  wagentLiveSettings,
  wagentPermissionChoices,
  type WagentChange,
  type WagentRuntimeOptions,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";

type Settings = Extract<WagentChange, { kind: "run-settings" }>["settings"];
export function validSettings(options: WagentRuntimeOptions, settings: Settings) {
  if (!wagentLiveSettings(options) || !Object.keys(settings).length) return false;
  const { model, effort, mode, serviceTier } = settings;
  const choices = wagentPermissionChoices(options);
  if (settings.permissionProfile && !choices.permissionProfile.includes(settings.permissionProfile))
    return false;
  if (settings.approvalPolicy && !choices.approvalPolicy.includes(settings.approvalPolicy))
    return false;
  if (settings.approvalsReviewer && !choices.approvalsReviewer.includes(settings.approvalsReviewer))
    return false;
  const current = options.currentSettings;
  const selected = model ?? current?.effectiveModel ?? current?.model;
  const entry = options.models.find((m) => m.model === selected || (!model && m.id === selected));
  if (model || effort) {
    if (!model || !effort || !entry?.supportedReasoningEfforts.some((e) => e.id === effort))
      return false;
  }
  if (mode && !options.collaborationModes?.some((m) => m.id === mode)) return false;
  if (
    serviceTier !== undefined &&
    (!entry?.serviceTiers?.length ||
      (serviceTier !== null && !entry.serviceTiers.some((tier) => tier.id === serviceTier)))
  )
    return false;
  return true;
}

const decodeResult = Schema.decodeUnknownSync(
  Schema.Struct({
    requestId: Schema.String,
    generation: Schema.String,
    threadId: Schema.String,
    targetTurnId: Schema.NullOr(Schema.String),
    requested: Schema.Record(Schema.String, Schema.NullOr(Schema.String)),
    thread: Schema.Struct({ status: Schema.String }),
    turn: Schema.Struct({
      status: Schema.String,
      fields: Schema.Array(Schema.String),
      code: Schema.optional(Schema.String),
    }),
  }),
);

// A saved thread default and an update to the in-flight turn have separate receipts.
export function settingsOutcome(
  raw: unknown,
  request: {
    requestId: string;
    expectedGeneration: string;
    expectedThreadId: string;
    expectedTurnId: string | null;
    settings: Settings;
  },
) {
  const { requestId, generation, threadId, targetTurnId, requested, thread, turn } =
    decodeResult(raw);
  const { settings } = request;
  if (
    requestId !== request.requestId ||
    generation !== request.expectedGeneration ||
    threadId !== request.expectedThreadId ||
    targetTurnId !== request.expectedTurnId ||
    Object.entries(settings).some(([key, value]) => requested[key] !== value) ||
    Object.keys(requested).some(
      (key) =>
        !Object.hasOwn(settings, key) &&
        !(key === "serviceTier" && requested[key] === null && (settings.model || settings.mode)),
    )
  )
    return "controlUnknown";
  if (thread.status === "rejected" || thread.status === "unsupported") return "rejected";
  if (thread.status !== "applied" || turn.status === "unknown") return "controlUnknown";
  if (turn.code === "SETTINGS_CHANGED") return "conflict";
  if (targetTurnId === null)
    return turn.status === "notRequested" && !turn.fields.length ? "applied" : "controlUnknown";
  const fields = Object.keys(settings).filter(
    (key) => !["mode", "permissionProfile", "approvalPolicy"].includes(key),
  );
  if (
    turn.status === "notAttempted" &&
    turn.code === "NEXT_TURN_ONLY" &&
    !fields.length &&
    !turn.fields.length
  )
    return "nextTurn";
  if (["unsupported", "rejected", "targetUnavailable"].includes(turn.status)) return "nextTurn";
  if (
    turn.status !== "applied" ||
    turn.code ||
    !fields.length ||
    turn.fields.length !== fields.length ||
    !fields.every((key) => turn.fields.includes(key))
  )
    return "controlUnknown";
  if (settings.permissionProfile || settings.approvalPolicy) return "permissionsNextTurn";
  return settings.mode ? "modeNextTurn" : "applied";
}
