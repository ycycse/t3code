import { WagentCatalog, WagentDetail } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";
import { agentFor, projectCatalog, projectTurns, wagentQuota } from "./adapter";

it("scopes remote ids to a login and orders mixed timestamp units by actual time", () => {
  const catalog = {
    projects: [
      {
        id: "a:b",
        name: "Repo",
        path: "/repo",
        sessions: [
          {
            id: "s1",
            title: "One",
            archived: false,
            updatedAt: 1_700_000_000_000,
            wagentKind: "claude",
            wagentUnread: true,
            wagentAttention: true,
          },
          {
            id: "s2",
            title: "Two",
            archived: false,
            updatedAt: 1_700_000_001,
            wagentKind: "codex",
            wagentWorking: true,
            wagentRuntime: { model: "gpt-5" },
          },
        ],
      },
    ],
  };
  const a = projectCatalog("login-a", catalog, "https://one.test:9443");
  const b = projectCatalog("login-b", catalog);
  expect(a.label).toBe("one.test:9443");
  expect(a.environmentId).not.toBe(b.environmentId);
  expect(a.rows.map(({ thread }) => thread.id)).toEqual(["s2", "s1"]);
  expect(a.rows[0]?.thread).toMatchObject({
    environmentId: a.environmentId,
    latestRun: { status: "running" },
    modelSelection: { instanceId: agentFor("codex").instanceId, model: "gpt-5" },
  });
  expect(a.rows[1]?.thread).toMatchObject({
    unread: true,
    hasPendingUserInput: true,
    modelSelection: { instanceId: agentFor("claude").instanceId },
  });
  expect(agentFor("unrecognized").displayName).toBe("WAgent");
});

it("preserves turn order, distinct native items and activity without inventing messages", () => {
  const entries = projectTurns(
    ["one", "two"].map((id) => ({
      id,
      status: "completed",
      timeline: [
        { kind: "user", id: "item", message: { text: "" } },
        { kind: "process", id: "item", summary: { count: 3 } },
        { kind: "assistant", id: "item", message: { text: "Done" } },
      ],
    })),
    "2026-12-01T12:00:00.000Z",
    { attachment: "Attachment", steps: (n) => n + " steps" },
  );
  expect(new Set(entries.map((e) => e.id)).size).toBe(6);
  expect(entries.slice(0, 3)).toMatchObject([
    { kind: "message", message: { role: "user", text: "Attachment", runId: "one" } },
    { kind: "work", entry: { tone: "tool", label: "3 steps" } },
    { kind: "message", message: { role: "assistant", text: "Done", runId: "one" } },
  ]);
});

it("renders only complete async user replies as question and answer pairs", () => {
  const reply = {
    question: "Which run?",
    answer: "Both",
    questionItemId: JSON.stringify(["request_user_input_async", "item", 0]),
  };
  const envelope =
    "<send_user_message_question_reply>\n" +
    JSON.stringify([reply]) +
    "\n</send_user_message_question_reply>";
  const example = "Example: " + envelope;
  const raw = envelope.replace("request_user_input_async", "other");
  const entries = projectTurns(
    [
      {
        id: "turn",
        status: "completed",
        timeline: [
          { kind: "user", id: "1", message: { text: envelope } },
          { kind: "user", id: "2", message: { text: raw } },
          { kind: "assistant", id: "3", message: { text: envelope } },
          { kind: "user", id: "4", message: { text: example } },
        ],
      },
    ],
    "2026-12-01T12:00:00.000Z",
    { attachment: "Attachment", steps: String },
  );
  expect(entries.map((e) => e.kind === "message" && e.message.text)).toEqual([
    "Which run?\n↳ Both",
    raw,
    envelope,
    example,
  ]);
});

const decodeCatalog = Schema.decodeSync(WagentCatalog);
const decodeDetail = Schema.decodeSync(WagentDetail);
const decodeUnknownDetail = Schema.decodeUnknownSync(WagentDetail);

it("hides other accounts and elapsed reset windows, even with cached model quotas", () => {
  const snapshot = {
    status: "scoped",
    remainingPercent: null,
    resetsAt: null,
    stale: false,
    refreshFailed: false,
    groups: [
      {
        modelGroup: "Gemini",
        status: "available",
        period: "5h",
        remainingPercent: 20,
        resetsAt: 101,
      },
      {
        modelGroup: "Other",
        status: "available",
        period: "week",
        remainingPercent: 45,
        resetsAt: 100,
      },
    ],
  };
  const session = {
    id: "one",
    title: "One",
    archived: false,
    wagentKind: "antigravity",
    wagentRuntime: { accountName: "alice", accountSource: "running", sessionQuota: snapshot },
  };
  const row = projectCatalog(
    "c",
    decodeCatalog({
      projects: [{ id: "p", name: "P", path: "/p", sessions: [session] }],
    }),
  ).rows[0]!;
  const detail = decodeDetail({
    id: "one",
    title: "One",
    revision: "r",
    turns: [],
    wagentShared: { generation: "g", available: true, accountName: "alice" },
  });
  for (const invalid of [
    { stale: true },
    { refreshFailed: true },
    { freshUntil: 100 },
    { groups: "unknown" },
  ]) {
    const old = decodeUnknownDetail({
      ...detail,
      wagentRuntime: {
        ...session.wagentRuntime,
        sessionQuota: { ...snapshot, ...invalid },
      },
    });
    expect(wagentQuota(old, row, 100)).toEqual([]);
  }
  expect(wagentQuota(detail, row, 100)).toMatchObject([{ group: "Gemini", left: 20 }]);
  expect(wagentQuota(detail, row, 101)).toEqual([]);
  expect(
    wagentQuota(
      { ...detail, wagentShared: { ...detail.wagentShared!, accountName: "bob" } },
      row,
      100,
    ),
  ).toEqual([]);
});

it("keeps workgroup identity and server ordering when several groups share a directory", () => {
  const base = { title: "Chat", archived: false };
  const sessions = [
    { ...base, id: "a", wagentWorkspaceId: "first", wagentWorkspace: "Old name" },
    { ...base, id: "b", wagentWorkspaceId: "second", wagentBtwAttention: true },
    { ...base, id: "c", wagentWorkspace: "Legacy" },
    { ...base, id: "d" },
    { ...base, id: "e", wagentWorkspaceId: "first" },
    { ...base, id: "f", wagentWorkspace: "first" },
  ];
  const projects = [{ id: "dir", path: "/repo", name: "Repo", sessions }];
  const catalog = projectCatalog("login", {
    projects,
    wagentWorkspaces: [
      { id: "second", name: "Zeta" },
      { id: "first", name: "Alpha" },
      { id: "first", name: "Other", nodeId: "other" },
    ],
  });
  expect(catalog.projects.map((p) => p.project.title)).toEqual([
    "Zeta / Repo",
    "Alpha / Repo",
    "Repo",
    "first / Repo",
    "Legacy / Repo",
  ]);
  expect(catalog.projects.map((p) => p.threads.map((t) => t.id))).toEqual([
    ["b"],
    ["a", "e"],
    ["d"],
    ["f"],
    ["c"],
  ]);
  expect(catalog.projects[0]?.threads[0]?.hasPendingUserInput).toBe(true);
  expect(new Set(catalog.projects.map((p) => p.project.id)).size).toBe(5);
  expect(
    projectCatalog("other", { projects }).rows.find((r) => r.thread.id === "a")?.project.id,
  ).toBe(catalog.projects[1]?.project.id);
});

it("separates archived sessions without leaving empty projects in the active sidebar", () => {
  const archived = {
    id: "old",
    archived: true,
    title: "Retired",
    wagentNativeSessionId: "native",
    wagentWorkspace: "Lab",
  };
  const {
    projects,
    rows,
    archived: archive,
  } = projectCatalog("session", {
    projects: [{ id: "repo", name: "Example", path: "/repo", sessions: [archived] }],
  });
  expect(projects).toEqual([]);
  expect(rows).toEqual([]);
  expect(archive).toEqual([
    { id: "old", nativeId: "native", title: "Retired", project: "Lab / Example" },
  ]);
});
