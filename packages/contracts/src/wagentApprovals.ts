import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const base = {
  id: Schema.NonEmptyString,
  threadId: Schema.NonEmptyString,
  turnId: Schema.optional(Schema.String),
  itemId: Schema.optional(Schema.String),
  createdAt: Schema.Number,
  title: Schema.String,
  description: Schema.optional(Schema.String),
};
export const WagentUserInput = Schema.Struct({
  ...base,
  kind: Schema.Literal("userInput"),
  isBlocking: Schema.Boolean,
  questions: Schema.Array(
    Schema.Struct({
      id: Schema.NonEmptyString,
      header: Schema.String,
      question: Schema.NonEmptyString,
      isOther: Schema.Boolean,
      isSecret: Schema.Boolean,
      multiSelect: Schema.optional(Schema.Boolean),
      canSkip: Schema.optional(Schema.Boolean),
      options: Schema.NullOr(
        Schema.Array(Schema.Struct({ label: Schema.NonEmptyString, description: Schema.String })),
      ),
    }),
  ),
});
export type WagentUserInput = typeof WagentUserInput.Type;
export const WagentAnswers = Schema.Union([
  Schema.Literal("skip"),
  Schema.Array(Schema.Array(Schema.String)),
]);
export type WagentAnswers = typeof WagentAnswers.Type;

const decisions = Schema.Array(Schema.Literals(["accept", "decline", "cancel"]));
const nullable = Schema.NullOr(Schema.String);
export const WagentApproval = Schema.Union([
  Schema.Struct({
    ...base,
    kind: Schema.Literal("commandApproval"),
    decisions,
    command: Schema.optional(Schema.String),
    cwd: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    ...base,
    kind: Schema.Literal("fileChangeApproval"),
    decisions,
    grantRoot: Schema.optional(Schema.String),
    review: Schema.optional(
      Schema.Struct({
        cwd: Schema.String,
        text: Schema.NonEmptyString,
        token: Schema.NonEmptyString,
      }),
    ),
  }),
  Schema.Struct({
    ...base,
    kind: Schema.Literal("permissionApproval"),
    permissions: Schema.Unknown,
    cwd: nullable,
    environmentId: nullable,
  }),
  Schema.Struct({
    ...base,
    kind: Schema.Literal("mcpElicitation"),
    mode: Schema.Literal("form"),
    fields: Schema.Tuple([
      Schema.Struct({
        name: Schema.Literal("optionId"),
        type: Schema.Literal("string"),
        options: Schema.Array(
          Schema.Struct({ value: Schema.NonEmptyString, label: Schema.String }),
        ),
      }),
    ]),
    wagentApprovalOptions: Schema.optional(
      Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String })),
    ),
  }),
]);
export type WagentApproval = typeof WagentApproval.Type;

// Reject unrecognized grants, including extra keys nested in file system rules.
const path = Schema.Union([
  Schema.Struct({ type: Schema.Literal("path"), path: Schema.String }),
  Schema.Struct({ type: Schema.Literal("glob_pattern"), pattern: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("special"),
    value: Schema.Union([
      Schema.Struct({ kind: Schema.Literals(["root", "minimal", "tmpdir", "slash_tmp"]) }),
      Schema.Struct({ kind: Schema.Literal("project_roots"), subpath: nullable }),
    ]),
  }),
]);
const paths = Schema.NullOr(Schema.Array(Schema.String));
const readPermissions = Schema.decodeUnknownOption(
  Schema.Struct({
    network: Schema.NullOr(Schema.Struct({ enabled: Schema.NullOr(Schema.Boolean) })),
    fileSystem: Schema.NullOr(
      Schema.Struct({
        read: paths,
        write: paths,
        globScanMaxDepth: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
        entries: Schema.optional(
          Schema.Array(Schema.Struct({ path, access: Schema.Literals(["read", "write", "deny"]) })),
        ),
      }),
    ),
  }),
  { onExcessProperty: "error" },
);

export type WagentApprovalChoice = {
  id: string;
  label?: string;
  response:
    | {
        decision: "accept" | "decline" | "cancel";
        reviewToken?: string;
        scope?: "turn" | "session";
      }
    | { action: "accept"; content: { optionId: string } };
};

// Both renderer and desktop derive choices from the request. Only the desktop builds the wire reply.
export function wagentApprovalChoices(
  item: WagentApproval,
  codex: boolean,
): WagentApprovalChoice[] {
  if (item.kind === "mcpElicitation") {
    const options = item.fields[0].options;
    if (codex || new Set(options.map((o) => o.value)).size !== options.length) return [];
    return options.map(({ value, label }) => ({
      id: value,
      label:
        item.wagentApprovalOptions?.find((o) => o.id === value)?.label.trim() || label || value,
      response: { action: "accept", content: { optionId: value } },
    }));
  }
  if (!codex) return [];
  if (item.kind === "permissionApproval") {
    const choices: WagentApprovalChoice[] = [];
    if (Option.isSome(readPermissions(item.permissions))) {
      choices.push(
        { id: "turn", response: { decision: "accept", scope: "turn" } },
        { id: "session", response: { decision: "accept", scope: "session" } },
      );
    }
    return [...choices, { id: "decline", response: { decision: "decline" } }];
  }
  const review = item.kind === "fileChangeApproval" ? item.review : undefined;
  const canReview = item.kind === "commandApproval" ? item.command?.trim() : review?.text.trim();
  return [...new Set(item.decisions)]
    .filter((d) => d !== "accept" || canReview)
    .map((decision) => ({
      id: decision,
      response: { decision, ...(decision === "accept" && review && { reviewToken: review.token }) },
    }));
}
