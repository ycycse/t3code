import { presentThreadShell, type EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  RuntimeRequestId,
  ThreadId,
  type WagentCatalog,
  type WagentDetail,
  type WagentProcessGroup,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { inferProjectTitleFromPath } from "@t3tools/client-runtime/state/projects";
import { deriveProjectIdentity } from "../../projectIdentity";
import type { SidebarProviderEntry } from "../sidebar/SidebarThreadRow";
import type { TimelineEntry, WorkLogEntry } from "../../session-logic";

// Companion owns the threads. Scope their display identities to this login, outside T3's
// environment registry, so a local thread with the same native id never handles a remote action.
type Session = WagentCatalog["projects"][number]["sessions"][number];

function instant(value: number | null | undefined) {
  const ms = value && value < 10_000_000_000 ? value * 1000 : value;
  return DateTime.makeUnsafe(ms && Math.abs(ms) <= 8.64e15 ? ms : 0);
}

function provider(driver: string, displayName: string): SidebarProviderEntry {
  return {
    instanceId: ProviderInstanceId.make(`wagent-${driver}`),
    driverKind: ProviderDriverKind.make(driver),
    displayName,
    enabled: true,
    models: [],
  };
}

const agents = new Map([
  ["codex", provider("codex", "Codex")],
  ["claude", provider("claudeAgent", "Claude")],
  ["antigravity", provider("antigravity", "Antigravity")],
  ["deepseek", provider("deepseek", "DeepSeek")],
]);
const fallback = provider("wagent", "WAgent");
export const wagentProviders = new Map<string, SidebarProviderEntry>(
  [...agents.values(), fallback].map((entry) => [entry.instanceId, entry]),
);

export function agentFor(kind?: string) {
  return agents.get(kind ?? "") ?? fallback;
}

function threadFor(project: EnvironmentProject, session: Session) {
  const agent = agentFor(session.wagentKind);
  const id = ThreadId.make(session.id);
  const updatedAt = instant(session.updatedAt ?? session.createdAt);
  const running = session.wagentWorking === true;
  const runId = running ? RunId.make(session.id) : null;
  const thread = presentThreadShell(project.environmentId, {
    id,
    projectId: project.id,
    title: session.title || session.id,
    providerInstanceId: agent.instanceId,
    modelSelection: {
      instanceId: agent.instanceId,
      model: session.wagentRuntime?.model || agent.displayName,
    },
    runtimeMode: "approval-required",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    activeProviderThreadId: null,
    lineage: { rootThreadId: id, parentThreadId: null, relationshipToParent: null },
    forkedFrom: null,
    createdBy: "user",
    creationSource: "web",
    latestRunId: runId,
    activeRunId: runId,
    status: running ? "running" : "idle",
    pendingRuntimeRequest:
      session.wagentAttention || session.wagentBtwAttention
        ? { id: RuntimeRequestId.make(session.id), kind: "user_input", createdAt: updatedAt }
        : null,
    latestVisibleMessage: null,
    latestUserMessageAt: updatedAt,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    providerInstanceHistory: [],
    itemCount: 0,
    visibleItemCount: 0,
    createdAt: instant(session.createdAt ?? session.updatedAt),
    updatedAt,
    lastVisitedAt: session.wagentUnread ? null : updatedAt,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    deletedAt: null,
  });
  return {
    ...thread,
    nativeId: session.wagentNativeSessionId,
    wagentBtwAttention: session.wagentBtwAttention,
    wagentRuntime: session.wagentRuntime,
    unread: session.wagentUnread ?? false,
    wagentKind: session.wagentKind,
  };
}

// Older sidebars saved account:wagent-<encoded directory>:<encoded workgroup>.
// Resolve even after the original directory has no remaining active sessions.
export function wagentProjectKey(account: string, key: string): string {
  const prefix = account + ":wagent-";
  if (!key.startsWith(prefix)) return key;
  const separator = key.indexOf(":", prefix.length);
  return separator < 0 ? key : account + ":workgroup:" + key.slice(separator + 1);
}

export function projectCatalog(connection: string, catalog: WagentCatalog, origin?: string) {
  const environmentId = EnvironmentId.make("wagent-" + connection);
  // Companion groups its projects by cwd, but assigns a workgroup to each session.
  // Keep the two identities separate even when they have the same display name.
  const groups = new Map(
    catalog.wagentWorkspaces
      ?.filter((group) => !group.nodeId || group.nodeId === "wagent-local")
      .map((group, index) => [group.id, { name: group.name, index }]),
  );
  const archived: {
    id: string;
    title: string;
    project: string;
    nativeId: string | null | undefined;
  }[] = [];
  const projects = catalog.projects
    .flatMap((source) => {
      const partitions = new Map<string, Session[]>();
      for (const session of source.sessions) {
        if (session.archived) {
          archived.push({
            id: session.id,
            title: session.title || session.id,
            project: [
              groups.get(session.wagentWorkspaceId ?? "")?.name || session.wagentWorkspace,
              source.name || source.path,
            ]
              .filter(Boolean)
              .join(" / "),
            nativeId: session.wagentNativeSessionId,
          });
          continue;
        }
        const key = session.wagentWorkspaceId
          ? "id:" + session.wagentWorkspaceId
          : session.wagentWorkspace
            ? "name:" + session.wagentWorkspace
            : "";
        const rows = partitions.get(key);
        if (rows) rows.push(session);
        else partitions.set(key, [session]);
      }
      return Array.from(partitions, ([key, sessions]) => {
        const workspaceId = sessions[0]?.wagentWorkspaceId || undefined;
        const group = workspaceId ? groups.get(workspaceId) : undefined;
        const workspace = group?.name || sessions[0]?.wagentWorkspace || workspaceId || "";
        const name = source.name || inferProjectTitleFromPath(source.path) || source.path;
        const title = workspace && workspace !== name ? workspace + " / " + name : name;
        const createdAt = DateTime.formatIso(instant(sessions[0]?.createdAt));
        // Companion projects have no T3 asset endpoint. Use the same stable mark as local projects.
        const { monogram, color } = deriveProjectIdentity(name);
        const project: EnvironmentProject = {
          id: ProjectId.make(
            "wagent-" + encodeURIComponent(source.id) + (key ? ":" + encodeURIComponent(key) : ""),
          ),
          environmentId,
          title,
          workspaceRoot: source.path,
          projectIcon: { kind: "monogram", text: monogram, color },
          defaultModelSelection: null,
          scripts: [],
          createdAt,
          updatedAt: createdAt,
        };
        const threads = sessions.map((session) => threadFor(project, session));
        const latestActivity = threads.reduce(
          (latest, thread) => (thread.updatedAt > latest ? thread.updatedAt : latest),
          threads[0]!.updatedAt,
        );
        return {
          project,
          name,
          latestActivity,
          threads,
          workspaceId,
          workspace,
          order: group?.index ?? groups.size,
        };
      });
    })
    .sort(
      (a, b) =>
        a.order - b.order ||
        a.workspace.localeCompare(b.workspace) ||
        a.project.title.localeCompare(b.project.title),
    );
  const rows = projects
    .flatMap(({ project, threads, workspace }) =>
      threads.map((thread) => ({ project, thread, workspace })),
    )
    .sort((a, b) => b.thread.updatedAt.localeCompare(a.thread.updatedAt));
  return {
    environmentId,
    archived,
    projects,
    rows,
    label: origin ? new URL(origin).host : fallback.displayName,
  };
}

export type WagentThreads = ReturnType<typeof projectCatalog>;
export type WagentRow = WagentThreads["rows"][number];

export function wagentModelSummary(detail: WagentDetail, row: WagentRow) {
  const provider = detail.wagentKind
    ? agentFor(detail.wagentKind)
    : (wagentProviders.get(row.thread.modelSelection.instanceId) ?? agentFor());
  const current = detail.interaction?.settings;
  const modelState = detail.wagentModelState;
  const effortState = detail.wagentEffortState;
  const model =
    current?.effectiveModel ||
    current?.model ||
    modelState?.availableModels.find((item) => item.id === modelState.currentModelId)?.label ||
    modelState?.currentModelId ||
    detail.wagentRuntime?.model ||
    row.thread.modelSelection.model;
  const effort =
    current?.effectiveEffort ||
    current?.effort ||
    effortState?.availableEfforts.find((item) => item.id === effortState.currentEffort)?.label ||
    effortState?.currentEffort ||
    detail.wagentRuntime?.effort ||
    row.thread.wagentRuntime?.effort;
  return { provider, current, model, effort };
}

// Only format a Codex async reply when it occupies the entire user message.
const readReplies = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.NonEmptyArray(
      Schema.Struct({
        question: Schema.String,
        answer: Schema.String,
        questionItemId: Schema.fromJsonString(
          Schema.Tuple([
            Schema.Literal("request_user_input_async"),
            Schema.NonEmptyString,
            Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
          ]),
        ),
      }),
    ),
  ),
  { onExcessProperty: "error" },
);

function userText(text: string) {
  const envelope =
    /^\s*<send_user_message_question_reply>([\s\S]+)<\/send_user_message_question_reply>\s*$/u.exec(
      text,
    );
  if (!envelope) return text;
  const decoded = readReplies(envelope[1]);
  return Option.isSome(decoded)
    ? decoded.value.map(({ question, answer }) => question + "\n↳ " + answer).join("\n\n")
    : text;
}

// Preserve the native order. A process summary is activity, never a fabricated assistant turn.
export function projectTurns(
  turns: WagentDetail["turns"],
  fallbackTime: string,
  labels: { attachment: string; steps: (count: number) => string },
  renderProcess?: (group: WagentProcessGroup, preview?: string) => WorkLogEntry["disclosure"],
): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  for (const turn of turns) {
    const runId = RunId.make(turn.id);
    const startedAt = turn.startedAt ? DateTime.formatIso(instant(turn.startedAt)) : fallbackTime;
    const endedAt = turn.completedAt ? DateTime.formatIso(instant(turn.completedAt)) : startedAt;
    let latestCommentary: WagentProcessGroup | undefined;
    const work = (
      key: string,
      label: string,
      tone: "error" | "info" | "tool",
      disclosure: WorkLogEntry["disclosure"] = { kind: "label" },
    ) => {
      const id = JSON.stringify([turn.id, "work", key]);
      entries.push({
        id,
        kind: "work",
        createdAt: startedAt,
        entry: {
          id,
          createdAt: startedAt,
          runId,
          label,
          tone,
          disclosure,
          ...(tone !== "tool" && { itemType: "system_notice" as const }),
        },
      });
    };
    for (const item of turn.timeline) {
      if (item.kind === "process") {
        const { count, revision, kinds } = item.summary;
        const group =
          revision && count > 0 ? { turnId: turn.id, groupId: item.id, revision } : undefined;
        if (!kinds || kinds.includes("commentary")) latestCommentary = group;
        work(item.id, labels.steps(count), "tool", group && renderProcess?.(group));
        continue;
      }
      const id = MessageId.make(JSON.stringify([turn.id, item.kind, item.id]));
      const createdAt = item.kind === "user" ? startedAt : endedAt;
      entries.push({
        id,
        kind: "message",
        createdAt,
        message: {
          id,
          role: item.kind,
          text:
            item.kind === "user"
              ? [
                  userText(item.message.text),
                  ...(item.message.attachments ?? [])
                    .filter((a) => a.type === "image")
                    .map((a) => "📎 " + (a.name || labels.attachment)),
                ]
                  .filter(Boolean)
                  .join("\n") || labels.attachment
              : item.message.text,
          runId,
          streaming: false,
          createdAt,
          updatedAt: createdAt,
        },
      });
    }
    const step = turn.currentStep?.commentary || turn.currentStep?.command;
    if (step) {
      // Companion abbreviates currentStep commentary to 240 UTF-16 units and an ellipsis.
      const abbreviated = turn.currentStep?.commentary && step.length === 241 && step.endsWith("…");
      work(
        "progress",
        step,
        "info",
        abbreviated && latestCommentary ? renderProcess?.(latestCommentary, step) : undefined,
      );
    }
    if (turn.deferredContent) work("deferred", turn.deferredContent.message, "info");
    if (turn.errorMessage) work("failure", turn.errorMessage, "error");
  }
  return entries;
}

// The catalog may describe the next account, even while a different account runs the turn.
// Never take a reset as evidence of a refill or combine snapshots across identities.
export function wagentQuota(detail: WagentDetail, row: WagentRow, nowSeconds: number) {
  const live = detail.wagentShared?.available ? detail.wagentShared.accountName : null;
  const snapshot = detail.wagentRuntime;
  const runtime =
    snapshot?.sessionQuota !== undefined || snapshot?.weeklyQuota !== undefined
      ? snapshot
      : row.thread.wagentRuntime;
  const account = live || snapshot?.accountName;
  if (
    !runtime ||
    runtime.accountSource === "next" ||
    runtime.accountSource === "observed" ||
    (account && runtime.accountName !== account) ||
    (live && runtime.accountSource !== "running")
  )
    return [];
  const quota = runtime.sessionQuota ?? runtime.weeklyQuota;
  if (
    !quota ||
    quota.stale ||
    quota.refreshFailed ||
    quota.identityUnverified ||
    (quota.freshUntil != null && quota.freshUntil <= nowSeconds)
  )
    return [];
  const windows =
    quota.status === "scoped"
      ? (quota.groups ?? [])
      : [{ ...quota, modelGroup: "", period: runtime.sessionQuota ? quota.period : "week" }];
  return windows.flatMap((item) => {
    const left = item.remainingPercent;
    const reset = item.resetsAt;
    if (
      item.status !== "available" ||
      left === null ||
      !(left >= 0 && left <= 100) ||
      (reset !== null && (!(reset > nowSeconds) || reset >= 1e11))
    )
      return [];
    const period = item.period;
    if (period !== "5h" && period !== "day" && period !== "month" && period !== "week") return [];
    return [
      {
        group: item.modelGroup,
        period,
        left,
        registered: quota.scope === "registered_account",
        reset: quota.resetState && quota.resetState !== "reported" ? null : reset,
      },
    ] as const;
  });
}
