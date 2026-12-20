// oxlint-disable-next-line effecttsgo/node-builtin-import -- exercise real HTTP cookie headers and split SSE frames using a loopback server
import * as NodeHttp from "node:http";

import { expect, it } from "vite-plus/test";
import { WagentRequest, WagentResponse, type WagentChange } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import type { WagentSession, WagentSessionStore } from "./session.ts";
import { createWagentClient } from "./client.ts";

const activeTurn = "11111111-0000-4000-8000-000000000000";
const decodeRequest = Schema.decodeSync(WagentRequest);
const encodeResponse = Schema.encodeSync(WagentResponse);

async function companion(sessions?: WagentSessionStore) {
  const replyStarted = Promise.withResolvers<void>();
  const finishReply = Promise.withResolvers<void>();
  const streamStarted = Promise.withResolvers<void>();
  const loginStarted = Promise.withResolvers<void>();
  const writes: unknown[] = [];
  const state = {
    logins: 0,
    offline: false,
    archived: false,
    explorer: true,
    unavailable: false,
    holdStream: false,
    holdLogin: false,
    unconfirmedSide: false,
    holdReply: false,
    revision: "rev",
    generation: "gen",
    turnId: "turn",
    busy: false,
    writableWhilePending: false,
    expired: false,
    kind: "codex",
    creationError: "",
    receiptId: "",
    capabilities: ["send"],
    hot: true,
    pending: [] as unknown[],
    notDispatched: false,
    runtimeGeneration: "gen",
    supported: true,
  };
  const server = NodeHttp.createServer(async (req, res) => {
    const path = req.url;
    const json = (value: unknown) => res.end(JSON.stringify(value));
    if (req.method === "POST" && req.headers.origin !== origin) return res.writeHead(403).end();
    if (state.offline) return res.writeHead(503).end();
    if (path === "/auth/login") {
      state.logins++;
      let body = "";
      for await (const chunk of req) body += chunk;
      if (
        req.method !== "POST" ||
        JSON.parse(body).username !== "test" ||
        JSON.parse(body).password !== "fake"
      )
        return res.writeHead(401).end();
      if (state.holdLogin) {
        loginStarted.resolve();
        return;
      }
      res.setHeader("Set-Cookie", "codex_hub_session=private; HttpOnly; Path=/");
      return json({ ok: true });
    }
    if (state.expired || req.headers.cookie !== "codex_hub_session=private")
      return res.writeHead(401).end();
    if (path === "/api/auth/context") return json({ draftScope: "scope" });
    if (req.headers["x-wagent-draft-scope"] !== "scope") return res.writeHead(401).end();
    if (path === "/api/wagent/capabilities")
      return json({ capabilities: state.explorer ? ["file-explorer-v1"] : [] });
    if (path?.startsWith("/api/wagent/sessions/abc/file-explorer/") && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const data = JSON.parse(raw);
      writes.push(data);
      if (path.endsWith("/list"))
        return json({
          entries: [{ name: "a.md", kind: "file" }],
          nextCursor: null,
          previousCursor: null,
          privateField: "secret",
        });
      if (path.endsWith("/meta")) return json({ version: "a".repeat(64), size: 3 });
      if (path.endsWith("/range")) {
        if (data.version !== "a".repeat(64)) return res.writeHead(409).end();
        return res
          .writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": 3 })
          .end("abc");
      }
    }
    if (path === "/api/wagent/new-session-options?harness=claude&source=a%2Bb")
      return json({
        defaultCwd: "/remote",
        accounts: [
          { id: "one", name: "One", harness: "claude", available: true, quota: "private" },
        ],
        harnesses: ["codex", "claude"],
        workspaces: [{ id: "team", name: "Team" }],
        defaultFlags: ["private"],
      });
    if (path === "/api/wagent/sessions" && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      writes.push(JSON.parse(raw));
      if (state.creationError) {
        res.statusCode = 409;
        return json({ error: state.creationError });
      }
      res.statusCode = 202;
      return json({ sessionId: "new", status: "starting" });
    }
    if (
      path === "/api/wagent/requests/33333333-0000-4000-8000-000000000000" &&
      req.method === "GET"
    )
      return json({
        requestId: state.receiptId,
        action: "create",
        status: "completed",
        sessionId: "new",
      });
    if (path === "/api/wagent/sessions/abc/metadata") {
      const current = () => ({
        sessionId: "abc",
        nativeSessionId: "sid",
        archived: state.archived,
        revision: "a".repeat(64),
      });
      if (req.method === "GET") return json(current());
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const data = JSON.parse(raw);
      writes.push(data);
      state.archived = data.patch.archived;
      return json({
        requestId: state.receiptId || data.requestId,
        sessionId: "abc",
        status: "updated",
        metadata: current(),
      });
    }
    if (path === "/api/catalog")
      return json({
        wagentWorkspaces: [{ id: "lab", name: "Lab", private: "strip me" }],
        projects: [
          {
            name: "Example",
            path: "/project",
            id: "project",
            sessions: [
              {
                id: "abc",
                title: "Example",
                archived: state.archived,
                wagentNativeSessionId: "sid",
                wagentWorkspaceId: "lab",
                wagentWorkspace: "Lab",
                private: "not for IPC",
              },
              { id: "old", title: "Archived", archived: true },
            ],
          },
        ],
      });
    if (
      req.method === "GET" &&
      path?.startsWith("/api/nodes/wagent-local/sessions/abc/turns/run%2B1/process?")
    ) {
      const query = new URL(path, origin).searchParams;
      if (query.get("revision") !== "rev") return res.writeHead(400).end();
      const tail =
        query.get("kinds") === "commentary" &&
        query.get("tail") === "1" &&
        query.get("limit") === "1";
      if (!tail && !(query.get("limit") === "20" && query.get("offset") === "20"))
        return res.writeHead(400).end();
      return json({
        nodeId: "wagent-local",
        sessionId: "abc",
        turnId: "run+1",
        revision: state.revision,
        groupId: query.get("group"),
        offset: tail ? 2 : 20,
        total: tail ? 3 : 21,
        entries: tail
          ? [{ id: "c", kind: "commentary", text: "full", private: true }]
          : [{ id: "cmd", kind: "command", command: "pwd", output: "private" }],
      });
    }
    const side = (id: string) => ({
      id,
      sessionId: "abc",
      viewId: "btw:abc:" + id,
      clientMessageId: state.unconfirmedSide ? undefined : id,
      status: "running",
      question: "Why?",
      private: "hidden",
    });
    const claudeQuestion = (id: string, phase: string) => ({
      parentKey: "abc",
      generation: "gen",
      nativeSessionId: "sid",
      requestId: id,
      question: "Why?",
      phase,
      ...(phase === "completed" && { answer: "Because." }),
    });
    if (path === "/api/wagent/sessions/abc/btw-context?previews=1")
      return json({
        id: "abc",
        wagentShared: { available: true, generation: state.generation },
        ...(state.kind === "claude"
          ? {
              wagentKind: "claude",
              wagentNativeSessionId: "sid",
              claudeSideQuestions: [claudeQuestion(activeTurn, "running")],
            }
          : { sides: [side("old")] }),
      });
    if (path?.startsWith("/api/wagent/sessions/abc/btw/gen/")) {
      const id = path.slice(path.lastIndexOf("/") + 1);
      return json(state.kind === "claude" ? claudeQuestion(id, "completed") : side(id));
    }
    if (path === "/api/nodes/wagent-local/sessions/abc?fresh=1")
      return json({
        id: "abc",
        title: "Example",
        revision: state.revision,
        wagentNativeSessionId: "sid",
        wagentShared: { available: true, generation: state.generation },
        wagentKind: state.kind,
        wagentCapabilities: state.capabilities,
        wagentPermissionState: {
          currentPermission: "default",
          availablePermissions: [{ id: "plan", label: "Plan" }],
        },
        wagentModelState: {
          currentModelId: "small",
          availableModels: [{ id: "large", label: "Large" }],
        },
        wagentEffortState: {
          currentEffort: "low",
          availableEfforts: [{ id: "high", label: "High" }],
        },
        interaction: {
          state: state.pending.length ? "waiting" : state.busy ? "running" : "idle",
          activeTurnId: state.busy ? activeTurn : null,
          canSteer: state.busy && state.kind === "codex",
          canSteerOriginalTurn: state.busy && state.kind === "deepseek",
          canSupplement: state.busy && state.kind === "claude",
          writable: !state.pending.length || state.writableWhilePending,
          pending: state.pending,
        },
        turns: [
          {
            id: "old",
            status: "completed",
            timeline: [
              { id: "u", kind: "user", message: { text: "hello", attachments: [] } },
              { id: "a", kind: "assistant", message: { text: "world" } },
            ],
          },
        ],
      });
    if (path === "/api/wagent/sessions/abc/history?cursor=cursor%2F%2B")
      return json({
        turns: [
          {
            id: "before",
            status: "completed",
            timeline: [{ id: "old", kind: "user", message: { text: "earlier" } }],
          },
        ],
        sourceRevision: "history-v1",
        olderCursor: null,
      });
    if (path === "/api/wagent/sessions/abc/events?generation=gen") {
      res.setHeader("Content-Type", "text/event-stream");
      res.write(": shared\n\nevent: cha");
      if (state.holdStream) {
        streamStarted.resolve();
        return;
      }
      res.end("nge\ndata: {}\n\n");
      return;
    }
    if (path === "/api/wagent/sessions/abc/runtime-options")
      return json({
        expectedGeneration: state.runtimeGeneration,
        models: [
          {
            id: "catalog-id",
            model: "large",
            displayName: "Large",
            defaultReasoningEffort: "high",
            supportedReasoningEfforts: [{ id: "high" }],
            serviceTiers: [{ id: "fast", name: "Fast" }],
          },
        ],
        currentSettings: { model: "large", effort: "high" },
        permissionProfiles: [
          { id: ":workspace", allowed: true },
          { id: ":danger-full-access", allowed: false },
        ],
        allowedApprovalPolicies: ["on-request", "untrusted"],
        availableApprovalReviewers: ["user", "auto_review"],
        allowedApprovalsReviewers: ["user"],
        collaborationModes: [{ id: "plan", name: "Plan" }],
        liveSettings: {
          protocol: 1,
          thread: state.supported ? "supported" : "unsupported",
          turn: "unknown",
        },
      });
    if (
      path?.startsWith("/api/wagent/sessions/abc/") &&
      req.method === "POST" &&
      !path.endsWith("/send")
    ) {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const action = path.split("/").at(-1);
      writes.push({ action, body });
      if (action === "btw-start" || action === "btw-stop") {
        const id = state.receiptId || body.clientMessageId || body.btwId;
        if (state.kind === "claude")
          return json(claudeQuestion(id, action === "btw-start" ? "running" : "cancelled"));
        return json({ ...side(id), status: action === "btw-start" ? "running" : "completed" });
      }
      const requestId = state.receiptId || body.requestId;
      if (action === "respond" && state.holdReply) {
        replyStarted.resolve();
        await finishReply.promise;
      }
      if (action === "respond")
        return json({ interactionId: state.receiptId || body.interactionId, status: "resolved" });
      if (action === "run-settings")
        return json({
          requestId,
          threadId: "sid",
          generation: "gen",
          targetTurnId: state.busy ? activeTurn : null,
          requested: body.settings,
          thread: { status: "applied" },
          turn: !state.busy
            ? { status: "notRequested", fields: [] }
            : !body.settings.model
              ? body.settings.approvalsReviewer
                ? { status: "applied", fields: ["approvalsReviewer"] }
                : { status: "notAttempted", fields: [], code: "NEXT_TURN_ONLY" }
              : state.hot
                ? { status: "applied", fields: ["model", "effort"] }
                : { status: "unsupported", code: "FEATURE_DISABLED", fields: [] },
        });
      if (action === "set-model" || action === "set-effort" || action === "set-permission")
        return json({
          requestId,
          threadId: "sid",
          status: "completed",
          permission: body.permission,
          modelId: body.modelId,
          effort: body.effort,
        });
      if (action === "queue") return json({ queued: { id: "later" } });
      if (action === "steer" && body.allowNextTurn)
        return json({
          kind: "native-supplement",
          threadId: "sid",
          requestId: state.receiptId || body.clientMessageId,
          turnId: activeTurn,
          ...(state.notDispatched
            ? { status: "failed", effect: "notDispatched" }
            : {
                actualTurnId: "55555555-0000-4000-8000-000000000000",
                delivery: "confirmed",
                status: "completed",
              }),
        });
      if (action === "steer" || action === "interrupt") return json({ turnId: activeTurn });
      return res.writeHead(404).end();
    }
    if (path === "/api/wagent/sessions/abc/send" && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      writes.push(JSON.parse(raw));
      if (state.unavailable) {
        res.statusCode = 503;
        return json({ error: "NATIVE_OUTCOME_UNKNOWN" });
      }
      return json({ turnId: state.turnId });
    }
    if (path === "/auth/logout") return json({ ok: true });
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test address");
  const origin = `http://127.0.0.1:${address.port}`;
  const client = createWagentClient(undefined, sessions);
  const invoke = async (input: WagentRequest) => encodeResponse(await client(decodeRequest(input)));
  const login = await invoke({
    op: "login",
    origin,
    username: "test",
    password: "fake",
    remember: Boolean(sessions),
  });
  if (login.type !== "connected") {
    await server[Symbol.asyncDispose]();
    throw new Error("Failed fixture login");
  }
  const target = { connection: login.connection, sessionId: "abc" };
  const send = {
    op: "send" as const,
    ...target,
    nativeId: "sid",
    generation: "gen",
    revision: "rev",
    clientMessageId: "33333333-0000-4000-8000-000000000000",
    text: "start",
  };
  return {
    login,
    setEnabled: client.setEnabled,
    loginStarted: loginStarted.promise,
    invoke,
    state,
    target,
    send,
    control: {
      op: "control" as const,
      ...target,
      nativeId: "sid",
      generation: "gen",
      revision: "rev",
      turnId: null,
      requestId: send.clientMessageId,
    },
    writes,
    replyStarted: replyStarted.promise,
    finishReply: finishReply.resolve,
    streamStarted: streamStarted.promise,
    [Symbol.asyncDispose]: () => server[Symbol.asyncDispose](),
  };
}

function memoryStore(): WagentSessionStore {
  let saved: WagentSession | undefined;
  return {
    read: () => saved,
    save: (login) => {
      saved = login;
      return true;
    },
    clear: () => {
      saved = undefined;
    },
  };
}

it("restores a live or cold login without sending credentials again or exposing the session", async () => {
  const store = memoryStore();
  await using c = await companion(store);
  expect(store.read()).toEqual({
    origin: c.login.origin,
    username: "test",
    cookie: "codex_hub_session=private",
  });
  expect(await c.invoke({ op: "restore" })).toEqual(c.login);
  const client = createWagentClient(undefined, store);
  client.setEnabled(undefined);
  expect(await client({ op: "restore" })).toEqual({ type: "error", code: "unavailable" });
  client.setEnabled(true);
  c.state.offline = true;
  expect(await client({ op: "restore" })).toEqual({ type: "error", code: "unavailable" });
  c.state.offline = false;
  const restored = await client({ op: "restore" });
  if (restored.type !== "connected") throw new Error("restore failed");
  expect(restored.connection).not.toBe(c.login.connection);
  expect(restored).toEqual({ ...c.login, connection: restored.connection, username: "test" });
  expect(JSON.stringify(restored)).not.toMatch(/codex_hub_session|private|draftScope|fake/);
  expect(c.state.logins).toBe(1);
  c.state.offline = true;
  await client({ op: "logout", connection: restored.connection });
  expect(await client({ op: "restore" })).toEqual({ type: "closed" });
});

it("forgets revoked sessions and disabled or opted-out logins across restarts", async () => {
  const store = memoryStore();
  await using c = await companion(store);
  const cold = () => createWagentClient(undefined, store);
  c.state.expired = true;
  expect(await cold()({ op: "restore" })).toEqual({ type: "error", code: "expired" });
  expect(store.read()).toBeUndefined();
  c.state.expired = false;
  const login = {
    op: "login",
    origin: c.login.origin,
    username: "test",
    password: "fake",
    remember: true,
  } as const;
  await c.invoke(login);
  expect(store.read()).toBeDefined();
  cold().setEnabled(false);
  expect(await cold()({ op: "restore" })).toEqual({ type: "closed" });
  await c.invoke(login);
  await c.invoke({ ...login, remember: false });
  expect(await cold()({ op: "restore" })).toEqual({ type: "closed" });
  expect(await c.invoke({ op: "restore" })).toMatchObject({ type: "connected" });
  await c.invoke(login);
  c.state.expired = true;
  expect(await c.invoke({ op: "restore" })).toEqual({ type: "error", code: "expired" });
  expect(store.read()).toBeUndefined();
});

it("invalidates a remembered session when an ordinary request expires", async () => {
  const store = memoryStore();
  await using c = await companion(store);
  c.state.expired = true;
  expect(await c.invoke({ op: "catalog", connection: c.login.connection })).toEqual({
    type: "error",
    code: "expired",
  });
  expect(store.read()).toBeUndefined();
  expect(await c.invoke({ op: "restore" })).toEqual({ type: "closed" });
});

it("reports when secure storage fails without losing the live login", async () => {
  const store = { ...memoryStore(), save: () => false };
  await using c = await companion(store);
  expect(c.login).toMatchObject({ type: "connected", rememberFailed: true });
  expect(store.read()).toBeUndefined();
  expect(await c.invoke({ op: "catalog", connection: c.login.connection })).toMatchObject({
    type: "catalog",
  });
});

it("archives and restores only the matching native session with a revision-checked patch", async () => {
  await using c = await companion();
  const input = {
    op: "archive" as const,
    ...c.target,
    nativeId: "sid",
    requestId: c.send.clientMessageId,
    archived: true,
  };
  expect(await c.invoke({ ...input, nativeId: "replacement" })).toMatchObject({
    type: "error",
    code: "conflict",
  });
  expect(c.writes).toEqual([]);
  expect(await c.invoke(input)).toEqual({ type: "archiveUpdated" });
  expect(await c.invoke({ ...input, requestId: activeTurn })).toEqual({ type: "archiveUpdated" });
  expect(c.writes).toEqual([
    { requestId: input.requestId, expectedRevision: "a".repeat(64), patch: { archived: true } },
  ]);
  expect(
    await c.invoke({
      ...input,
      requestId: "22222222-0000-4000-8000-000000000000",
      archived: false,
    }),
  ).toEqual({ type: "archiveUpdated" });
  expect(c.state.archived).toBe(false);
  expect(c.writes).toHaveLength(2);
});

it("does not retry or accept a metadata receipt for another request", async () => {
  await using c = await companion();
  c.state.receiptId = activeTurn;
  expect(
    await c.invoke({
      op: "archive",
      ...c.target,
      nativeId: "sid",
      requestId: c.send.clientMessageId,
      archived: true,
    }),
  ).toMatchObject({ type: "error", code: "invalid" });
  expect(c.writes).toHaveLength(1);
});

it("uses the Companion cookie and login scope without exposing either to the renderer", async () => {
  await using c = await companion();
  expect(JSON.stringify(c.login)).not.toMatch(/private|scope|fake|not for IPC/);
  expect(c.login.catalog.wagentWorkspaces).toEqual([{ id: "lab", name: "Lab" }]);
  expect(c.login.catalog.projects[0]?.sessions[0]?.wagentWorkspaceId).toBe("lab");
  expect(c.login.catalog.projects[0]?.sessions.map((s) => s.id)).toEqual(["abc", "old"]);
  expect(await c.invoke({ op: "history", ...c.target, cursor: "cursor/+" })).toMatchObject({
    type: "history",
    history: {
      turns: [{ id: "before", timeline: [{ message: { text: "earlier" } }] }],
      sourceRevision: "history-v1",
      olderCursor: null,
    },
  });
  const value = await c.invoke({ op: "detail", ...c.target });
  expect(value).toMatchObject({
    type: "detail",
    detail: {
      turns: [{ timeline: [{ message: { text: "hello" } }, { message: { text: "world" } }] }],
    },
  });
  expect(await c.invoke({ op: "watch", busy: false, ...c.target, generation: "gen" })).toEqual({
    type: "changed",
  });
  expect(await c.invoke({ op: "logout", connection: c.login.connection })).toEqual({
    type: "closed",
  });
  expect(await c.invoke(c.send)).toEqual({ type: "error", code: "expired" });
  expect(c.writes).toHaveLength(0);
});

it("binds lazy activity to its snapshot and returns only public step fields", async () => {
  await using c = await companion();
  const group = {
    op: "process" as const,
    ...c.target,
    turnId: "run+1",
    groupId: "process:a&b",
    revision: "rev",
  };
  const last = await c.invoke({ ...group, page: "latestCommentary" });
  expect(last).toMatchObject({
    type: "process",
    page: { groupId: group.groupId, entries: [{ text: "full" }] },
  });
  const steps = await c.invoke({ ...group, page: 20 });
  expect(steps).toMatchObject({
    type: "process",
    page: { offset: 20, entries: [{ command: "pwd" }] },
  });
  expect(JSON.stringify([last, steps])).not.toContain("private");
  c.state.revision = "new";
  expect(await c.invoke({ ...group, page: "latestCommentary" })).toEqual({
    type: "error",
    code: "conflict",
  });
  expect(c.writes).toHaveLength(0);
});

it("creates through Companion with scoped options and only the requested public fields", async () => {
  await using c = await companion();
  const { connection } = c.target;
  const options = await c.invoke({ op: "options", connection, harness: "claude", source: "a+b" });
  expect(options).toMatchObject({
    type: "options",
    options: { defaultCwd: "/remote", accounts: [{ id: "one" }] },
  });
  expect(JSON.stringify(options)).not.toContain("private");
  const requestId = c.send.clientMessageId;
  const params = {
    harness: "claude" as const,
    cwd: "/remote",
    accountId: "one",
    workspaceId: "team",
    name: "Review",
  };
  expect(await c.invoke({ op: "create", connection, requestId, params })).toEqual({
    type: "created",
    sessionId: "new",
    status: "starting",
  });
  expect(c.writes).toEqual([{ requestId, ...params }]);
});

it("separates a rejected directory from an uncertain launch and binds the receipt to its request", async () => {
  await using c = await companion();
  const { connection } = c.target;
  const requestId = c.send.clientMessageId;
  const params = { harness: "codex" as const, cwd: "/remote", accountId: "auto" };
  c.state.creationError = "DIRECTORY_UNAVAILABLE";
  expect(
    await c.invoke({
      op: "create",
      connection,
      requestId: "33333333-0000-4000-8000-000000000001",
      params,
    }),
  ).toEqual({ type: "error", code: "directory" });
  c.state.creationError = "CREATE_FAILED";
  const uncertain = { type: "error", code: "createUnknown" };
  expect(await c.invoke({ op: "create", connection, requestId, params })).toEqual(uncertain);
  const check = { op: "creationStatus" as const, connection, requestId };
  expect(await c.invoke(check)).toEqual(uncertain);
  c.state.receiptId = requestId;
  expect(await c.invoke(check)).toEqual({ type: "created", sessionId: "new", status: "completed" });
  expect(c.writes).toHaveLength(2);
  expect(c.writes[1]).toEqual({ requestId, cwd: "/remote", accountId: "auto" });
});

it("closes active and pending logins when disabled and requires a fresh sign-in", async () => {
  await using c = await companion();
  const login = {
    op: "login",
    origin: c.login.origin,
    username: "test",
    password: "fake",
  } as const;
  c.state.holdStream = true;
  const events = c.invoke({ op: "watch", ...c.target, busy: false, generation: "gen" });
  await c.streamStarted;
  c.state.holdLogin = true;
  const late = c.invoke(login);
  await c.loginStarted;
  c.setEnabled(false);
  c.state.holdLogin = false;
  expect(await events).toEqual({ type: "closed" });
  expect(await late).toMatchObject({ type: "error" });
  for (const input of [login, c.send]) {
    expect(await c.invoke(input)).toEqual({ type: "error", code: "unavailable" });
  }
  c.setEnabled(true);
  expect(await c.invoke(c.send)).toEqual({ type: "error", code: "expired" });
  expect(c.writes).toEqual([]);
  expect(await c.invoke(login)).toMatchObject({ type: "connected" });
});

it("closes a session subscription on navigation without ending the login", async () => {
  await using c = await companion();
  c.state.holdStream = true;
  const pending = c.invoke({ op: "watch", ...c.target, busy: false, generation: "gen" });
  await c.streamStarted;
  expect(await c.invoke({ op: "unwatch", connection: c.target.connection })).toEqual({
    type: "closed",
  });
  expect(await pending).toEqual({ type: "closed" });
  expect(await c.invoke(c.send)).toEqual({ type: "sent", turnId: "turn" });
});

it("refuses delivery after session replacement, a busy turn or authentication loss", async () => {
  await using c = await companion();
  for (const request of [
    { ...c.send, nativeId: "other" },
    { ...c.send, generation: "old" },
    { ...c.send, revision: "old" },
  ]) {
    expect(await c.invoke(request)).toEqual({ type: "error", code: "conflict" });
  }
  c.state.busy = true;
  expect(await c.invoke(c.send)).toEqual({ type: "error", code: "conflict" });
  c.state.expired = true;
  expect(await c.invoke(c.send)).toEqual({ type: "error", code: "expired" });
  expect(c.writes).toHaveLength(0);
});

it("binds native sends to the viewed turn and never retries an ambiguous success", async () => {
  await using c = await companion();
  expect(await c.invoke(c.send)).toEqual({ type: "sent", turnId: "turn" });
  const common = {
    expectedThreadId: "sid",
    text: "start",
    expectedRevision: "rev",
    expectedGeneration: "gen",
  };
  c.state.kind = "claude";
  c.state.turnId = "";
  const clientMessageId = "44444444-0000-4000-8000-000000000000";
  expect(await c.invoke({ ...c.send, clientMessageId })).toEqual({
    type: "error",
    code: "uncertain",
  });
  expect(c.writes).toEqual([
    { ...common, clientMessageId: c.send.clientMessageId },
    { ...common, clientMessageId, expectedTurnId: null },
  ]);
});

it("does not replay a message when the backend returns an unknown outcome", async () => {
  await using c = await companion();
  c.state.unavailable = true;
  expect(await c.invoke(c.send)).toEqual({ type: "error", code: "uncertain" });
  expect(c.writes).toHaveLength(1);
});

it("pairs Codex model and effort and distinguishes a hot update from a saved default", async () => {
  await using c = await companion();
  const settings = { model: "large", effort: "high" };
  const change = { kind: "run-settings" as const, settings };
  const input = { ...c.control, turnId: activeTurn, change };
  c.state.busy = true;
  expect(await c.invoke(input)).toEqual({ type: "controlled", result: "applied" });
  expect(c.writes).toEqual([
    {
      action: "run-settings",
      body: {
        requestId: input.requestId,
        expectedGeneration: "gen",
        expectedThreadId: "sid",
        expectedTurnId: activeTurn,
        settings,
      },
    },
  ]);
  expect(
    await c.invoke({
      ...input,
      requestId: "22222222-0000-4000-8000-000000000000",
      change: { ...change, settings: { ...settings, mode: "plan" } },
    }),
  ).toEqual({ type: "controlled", result: "modeNextTurn" });
  c.state.hot = false;
  expect(await c.invoke({ ...input, requestId: "44444444-0000-4000-8000-000000000000" })).toEqual({
    type: "controlled",
    result: "nextTurn",
  });
  c.state.receiptId = "another";
  expect(await c.invoke({ ...input, requestId: "55555555-0000-4000-8000-000000000000" })).toEqual({
    type: "error",
    code: "controlUnknown",
  });
  expect(c.writes).toHaveLength(4);
});

it("revalidates Codex choices, generation and support before dispatching settings", async () => {
  await using c = await companion();
  const update = (settings: {
    model?: string;
    effort?: string;
    serviceTier?: string | null;
    mode?: string;
  }) => c.invoke({ ...c.control, change: { kind: "run-settings", settings } });
  for (const settings of [
    {},
    { model: "large" },
    { effort: "high" },
    { model: "large", effort: "low" },
    { mode: "other" },
    { serviceTier: "unknown" },
  ])
    expect(await update(settings)).toEqual({ type: "error", code: "rejected" });
  c.state.supported = false;
  expect(await update({ mode: "plan" })).toEqual({ type: "error", code: "rejected" });
  c.state.supported = true;
  c.state.runtimeGeneration = "replaced";
  expect(await update({ serviceTier: "fast" })).toEqual({ type: "error", code: "conflict" });
  expect(c.writes).toHaveLength(0);
  c.state.runtimeGeneration = "gen";
  expect(await update({ serviceTier: null, mode: "plan" })).toEqual({
    type: "controlled",
    result: "applied",
  });
  expect(c.writes).toMatchObject([
    { action: "run-settings", body: { settings: { mode: "plan", serviceTier: null } } },
  ]);
});

it("only changes advertised external controls at the same idle revision", async () => {
  await using c = await companion();
  c.state.kind = "claude";
  const model = { ...c.control, change: { kind: "set-model" as const, value: "large" } };
  const effort = {
    ...c.control,
    requestId: "44444444-0000-4000-8000-000000000000",
    change: { kind: "set-effort" as const, value: "high" },
  };
  expect(await c.invoke(model)).toEqual({ type: "error", code: "conflict" });
  c.state.capabilities.push("set-model", "set-effort");
  expect(await c.invoke({ ...model, revision: "stale" })).toEqual({
    type: "error",
    code: "conflict",
  });
  c.state.busy = true;
  expect(await c.invoke({ ...effort, turnId: activeTurn })).toEqual({
    type: "error",
    code: "conflict",
  });
  c.state.busy = false;
  expect(await c.invoke(model)).toEqual({ type: "controlled", result: "applied" });
  c.state.receiptId = "unrelated";
  expect(await c.invoke(effort)).toEqual({ type: "error", code: "controlUnknown" });
  const expected = {
    expectedGeneration: "gen",
    expectedThreadId: "sid",
    expectedTurnId: null,
    expectedRevision: "rev",
    requestId: c.control.requestId,
  };
  expect(c.writes).toEqual([
    { action: "set-model", body: { ...expected, modelId: "large" } },
    { action: "set-effort", body: { ...expected, requestId: effort.requestId, effort: "high" } },
  ]);
});

it("targets the exact running turn for queue, steer and interrupt, never falling back to send", async () => {
  await using c = await companion();
  c.state.busy = true;
  const interrupt = { ...c.control, turnId: activeTurn, change: { kind: "interrupt" as const } };
  const steer = { ...c.send, followUp: { action: "steer" as const, turnId: activeTurn } };
  expect(await c.invoke({ ...interrupt, turnId: "old" })).toEqual({
    type: "error",
    code: "conflict",
  });
  expect(await c.invoke(steer)).toEqual({ type: "sent", turnId: activeTurn });
  const clientMessageId = "44444444-0000-4000-8000-000000000000";
  expect(
    await c.invoke({
      ...c.send,
      clientMessageId,
      followUp: { action: "queue", turnId: activeTurn },
    }),
  ).toEqual({
    type: "queued",
    id: "later",
  });
  expect(await c.invoke(interrupt)).toEqual({ type: "controlled", result: "interrupted" });
  c.state.busy = false;
  expect(await c.invoke(steer)).toEqual({ type: "error", code: "conflict" });
  const body = {
    clientMessageId: c.send.clientMessageId,
    text: "start",
    expectedGeneration: "gen",
    expectedThreadId: "sid",
    expectedTurnId: activeTurn,
  };
  expect(c.writes).toEqual([
    { action: "steer", body },
    { action: "queue", body: { ...body, clientMessageId } },
    {
      action: "interrupt",
      body: { expectedGeneration: "gen", expectedThreadId: "sid", turnId: activeTurn },
    },
  ]);
});

it("uses exact steering on DeepSeek and requires explicit cross-turn confirmation for Claude", async () => {
  await using c = await companion();
  c.state.busy = true;
  c.state.kind = "deepseek";
  c.state.capabilities = ["steer"];
  const input = { ...c.send, followUp: { action: "steer" as const, turnId: activeTurn } };
  expect(await c.invoke(input)).toEqual({ type: "sent", turnId: activeTurn });
  c.state.kind = "claude";
  c.state.capabilities = ["supplement"];
  expect(await c.invoke(input)).toEqual({ type: "error", code: "conflict" });
  const supplement = {
    ...c.send,
    clientMessageId: "44444444-0000-4000-8000-000000000000",
    followUp: { action: "supplement" as const, turnId: activeTurn },
  };
  expect(await c.invoke(supplement)).toEqual({
    type: "sent",
    turnId: "55555555-0000-4000-8000-000000000000",
  });
  const body = {
    text: "start",
    expectedGeneration: "gen",
    expectedTurnId: activeTurn,
    expectedThreadId: "sid",
  };
  expect(c.writes).toEqual([
    { action: "steer", body: { ...body, clientMessageId: c.send.clientMessageId } },
    {
      action: "steer",
      body: { ...body, clientMessageId: supplement.clientMessageId, allowNextTurn: true },
    },
  ]);
  c.state.notDispatched = true;
  expect(
    await c.invoke({ ...supplement, clientMessageId: "77777777-0000-4000-8000-000000000000" }),
  ).toEqual({ type: "error", code: "rejected" });
  c.state.receiptId = "stale";
  expect(
    await c.invoke({ ...supplement, clientMessageId: "66666666-0000-4000-8000-000000000000" }),
  ).toEqual({ type: "error", code: "uncertain" });
});

const approvalBase = {
  id: "request",
  threadId: "sid",
  turnId: activeTurn,
  createdAt: 1234,
  title: "Review command",
};
const command = {
  ...approvalBase,
  itemId: "cmd1",
  kind: "commandApproval",
  decisions: ["accept", "cancel"],
  command: "git status",
  cwd: "/repo",
} as const;

it("checks question identity and offered choices before sending an answer or explicit skip", async () => {
  await using c = await companion();
  const question = {
    id: "choice",
    header: "",
    question: "Which run?",
    isOther: false,
    isSecret: false,
    options: [
      { label: "A", description: "" },
      { label: "B", description: "" },
    ],
  };
  const item = {
    ...approvalBase,
    kind: "userInput",
    isBlocking: false,
    questions: [question],
  } as const;
  c.state.busy = true;
  c.state.pending = [item];
  const respond = (answers: readonly (readonly string[])[] | "skip") =>
    c.invoke({
      ...c.control,
      turnId: activeTurn,
      change: { kind: "respond", approval: item, answers },
    });
  for (const bad of [[], [[]], [["C"]], [["A", "B"]]])
    expect(await respond(bad)).toEqual({ type: "error", code: "rejected" });
  c.state.pending = [{ ...item, questions: [{ ...question, question: "Changed?" }] }];
  expect(await respond([["B"]])).toEqual({ type: "error", code: "conflict" });
  expect(c.writes).toEqual([]);
  c.state.busy = false;
  c.state.writableWhilePending = true;
  c.state.pending = [item];
  const idle = (answers: "skip" | readonly (readonly string[])[]) =>
    c.invoke({ ...c.control, change: { kind: "respond", approval: item, answers } });
  expect(await idle("skip")).toEqual({ type: "error", code: "rejected" });
  expect(await idle([["B"]])).toEqual({ type: "controlled", result: "resolved" });
  c.state.busy = true;
  c.state.writableWhilePending = false;
  const next = { ...item, id: "next" };
  c.state.pending = [next];
  expect(
    await c.invoke({
      ...c.control,
      turnId: activeTurn,
      change: { kind: "respond", approval: next, answers: "skip" },
    }),
  ).toEqual({ type: "controlled", result: "resolved" });
  expect(c.writes).toEqual([
    {
      action: "respond",
      body: {
        interactionId: item.id,
        expectedGeneration: "gen",
        response: { answers: { choice: ["B"] } },
      },
    },
    {
      action: "respond",
      body: {
        interactionId: next.id,
        expectedGeneration: "gen",
        response: { intent: "skip", questionIds: ["choice"] },
      },
    },
  ]);
});

it("reviews exactly the command on screen even while the composer cannot send", async () => {
  await using c = await companion();
  c.state.busy = true;
  c.state.pending = [command, { kind: "futureForm", id: "other", secret: "private" }];
  const result = await c.invoke({ ...c.target, op: "detail" });
  expect(result).toMatchObject({
    detail: {
      interaction: { writable: false, state: "waiting", pending: [command, { id: "other" }] },
    },
  });
  expect(JSON.stringify(result)).not.toContain("private");
  const input = {
    ...c.control,
    turnId: activeTurn,
    change: { kind: "respond", approval: command, choice: "accept" },
  } as const;
  expect(await c.invoke({ ...input, change: { ...input.change, choice: "decline" } })).toEqual({
    type: "error",
    code: "rejected",
  });
  c.state.pending = [{ ...command, command: "another command" }];
  expect(await c.invoke(input)).toEqual({ type: "error", code: "conflict" });
  c.state.pending = [];
  expect(await c.invoke(input)).toEqual({ type: "error", code: "conflict" });
  c.state.pending = [command];
  expect(await c.invoke({ ...input, generation: "stale" })).toEqual({
    type: "error",
    code: "conflict",
  });
  expect(await c.invoke({ ...input, turnId: "old" })).toEqual({ type: "error", code: "conflict" });
  expect(c.writes).toEqual([]);
  expect(await c.invoke(input)).toEqual({ type: "controlled", result: "resolved" });
  expect(c.writes).toEqual([
    {
      action: "respond",
      body: {
        expectedGeneration: "gen",
        interactionId: "request",
        response: { decision: "accept" },
      },
    },
  ]);
  c.state.receiptId = "unrelated";
  expect(await c.invoke({ ...input, change: { ...input.change, choice: "cancel" } })).toEqual({
    type: "error",
    code: "controlUnknown",
  });
  expect(c.writes).toHaveLength(2);
  expect(c.writes[1]).toMatchObject({ body: { response: { decision: "cancel" } } });
});

it("binds file approval to the displayed patch token and refuses an incomplete review", async () => {
  await using c = await companion();
  c.state.busy = true;
  const file = {
    ...approvalBase,
    kind: "fileChangeApproval",
    threadId: "child",
    turnId: "child-turn",
    decisions: ["accept", "decline"],
  } as const;
  const reviewed = { ...file, review: { token: "one", text: "+line", cwd: "/repo" } };
  const submit = (approval: typeof file | typeof reviewed, choice = "accept") =>
    c.invoke({ ...c.control, turnId: activeTurn, change: { kind: "respond", approval, choice } });
  c.state.pending = [file];
  expect(await submit(file)).toEqual({ type: "error", code: "rejected" });
  c.state.pending = [{ ...reviewed, review: { ...reviewed.review, token: "two" } }];
  expect(await submit(reviewed)).toEqual({ type: "error", code: "conflict" });
  expect(c.writes).toEqual([]);
  c.state.pending = [reviewed];
  expect(await submit(reviewed)).toEqual({ type: "controlled", result: "resolved" });
  expect(c.writes[0]).toMatchObject({
    body: { response: { decision: "accept", reviewToken: "one" } },
  });
});

it("never fabricates a grant or accepts an unknown permission, even for an entire session", async () => {
  await using c = await companion();
  c.state.busy = true;
  const submit = (permissions: unknown, choice: string) => {
    const approval = {
      ...approvalBase,
      kind: "permissionApproval",
      cwd: null,
      environmentId: null,
      permissions,
    } as const;
    c.state.pending = [approval];
    return c.invoke({
      ...c.control,
      turnId: activeTurn,
      change: { kind: "respond", approval, choice },
    });
  };
  const unknown = { network: { enabled: true, extra: true }, fileSystem: null };
  expect(await submit(unknown, "session")).toEqual({ type: "error", code: "rejected" });
  expect(c.writes).toEqual([]);
  await submit(unknown, "decline");
  await submit({ network: { enabled: true }, fileSystem: null }, "turn");
  expect(c.writes).toEqual([
    {
      action: "respond",
      body: {
        expectedGeneration: "gen",
        interactionId: "request",
        response: { decision: "decline" },
      },
    },
    {
      action: "respond",
      body: {
        expectedGeneration: "gen",
        interactionId: "request",
        response: { decision: "accept", scope: "turn" },
      },
    },
  ]);
});

it("only posts a native option or mode offered for the current target", async () => {
  await using c = await companion();
  c.state.kind = "claude";
  c.state.busy = true;
  const approval = {
    ...approvalBase,
    kind: "mcpElicitation",
    mode: "form",
    fields: [{ name: "optionId", type: "string", options: [{ value: "deny", label: "No" }] }],
  } as const;
  c.state.pending = [approval];
  const answer = (choice: string) =>
    c.invoke({ ...c.control, turnId: activeTurn, change: { kind: "respond", approval, choice } });
  expect(await answer("deny")).toEqual({ type: "error", code: "conflict" });
  c.state.capabilities = ["respond", "set-permission"];
  c.state.pending = [approval, approval];
  expect(await answer("deny")).toEqual({ type: "error", code: "conflict" });
  c.state.busy = false;
  const missingTurn = { ...approval, turnId: undefined };
  c.state.pending = [missingTurn];
  expect(
    await c.invoke({
      ...c.control,
      change: { kind: "respond", approval: missingTurn, choice: "deny" },
    }),
  ).toEqual({ type: "error", code: "conflict" });
  c.state.busy = true;
  c.state.pending = [approval];
  expect(await answer("yes")).toEqual({ type: "error", code: "rejected" });
  const mode = (previousPermission: string) =>
    c.invoke({
      ...c.control,
      requestId: "77777777-0000-4000-8000-000000000000",
      turnId: c.state.busy ? activeTurn : null,
      change: { kind: "set-permission", value: "plan", previousPermission },
    });
  expect(await mode("default")).toEqual({ type: "error", code: "conflict" });
  expect(c.writes).toEqual([]);
  expect(await answer("deny")).toEqual({ type: "controlled", result: "resolved" });
  expect(c.writes[0]).toMatchObject({
    action: "respond",
    body: {
      requestId: c.control.requestId,
      expectedThreadId: "sid",
      expectedTurnId: activeTurn,
      response: { action: "accept", content: { optionId: "deny" } },
    },
  });
  c.state.busy = false;
  c.state.pending = [];
  expect(await mode("auto")).toEqual({ type: "error", code: "conflict" });
  expect(await mode("default")).toEqual({ type: "controlled", result: "applied" });
  expect(c.writes[1]).toMatchObject({
    action: "set-permission",
    body: { expectedRevision: "rev", previousPermission: "default", permission: "plan" },
  });
});

it("limits Codex permission edits to allowed settings and separates reviewer changes from defaults", async () => {
  await using c = await companion();
  c.state.busy = true;
  let number = 0;
  const save = (settings: Extract<WagentChange, { kind: "run-settings" }>["settings"]) =>
    c.invoke({
      ...c.control,
      requestId: `11111111-0000-4000-8000-${String(++number).padStart(12, "0")}`,
      turnId: activeTurn,
      change: { kind: "run-settings", settings },
    });
  for (const settings of [
    { permissionProfile: ":danger-full-access" },
    { approvalPolicy: "never" },
    { approvalsReviewer: "auto_review" },
  ] as const)
    expect(await save(settings)).toEqual({ type: "error", code: "rejected" });
  expect(c.writes).toEqual([]);
  expect(await save({ permissionProfile: ":workspace", approvalPolicy: "on-request" })).toEqual({
    type: "controlled",
    result: "nextTurn",
  });
  expect(await save({ approvalsReviewer: "user", approvalPolicy: "untrusted" })).toEqual({
    type: "controlled",
    result: "permissionsNextTurn",
  });
  expect(await save({ approvalsReviewer: "user" })).toEqual({
    type: "controlled",
    result: "applied",
  });
});

it("locks concurrent replies before re-reading the pending request", async () => {
  await using c = await companion();
  c.state.busy = true;
  c.state.pending = [command];
  c.state.holdReply = true;
  const input = {
    ...c.control,
    turnId: activeTurn,
    change: { kind: "respond", approval: command, choice: "accept" },
  } as const;
  const first = c.invoke(input);
  const second = c.invoke({ ...input, change: { ...input.change, choice: "cancel" } });
  await c.replyStarted;
  c.finishReply();
  expect(await first).toEqual({ type: "controlled", result: "resolved" });
  expect(await second).toEqual({ type: "error", code: "conflict" });
  expect(c.writes).toHaveLength(1);
});

it("forwards only explicitly chosen Codex launch permissions", async () => {
  await using c = await companion();
  const launchSettings = {
    sandboxMode: "read-only",
    approvalPolicy: "on-request",
    approvalsReviewer: "user",
  } as const;
  const requestId = c.send.clientMessageId;
  await c.invoke({
    op: "create",
    connection: c.target.connection,
    requestId,
    params: { harness: "codex", accountId: "one", cwd: "/remote", launchSettings },
  });
  expect(c.writes).toEqual([{ requestId, accountId: "one", cwd: "/remote", launchSettings }]);
});

it("starts and ends a Codex branch without steering or interrupting the active parent", async () => {
  await using c = await companion();
  c.state.busy = true;
  const target = { ...c.target, kind: "codex" as const, generation: "gen", nativeId: "sid" };
  const requestId = c.send.clientMessageId;
  const directory = await c.invoke({ ...target, op: "btwContext" });
  expect(directory).toMatchObject({
    type: "btwContext",
    context: { sides: [{ viewId: "btw:abc:old" }] },
  });
  expect(JSON.stringify(directory)).not.toContain("private");
  expect(await c.invoke({ ...target, op: "btwStart", requestId, text: "Why?" })).toMatchObject({
    type: "btwSide",
    side: { viewId: "btw:abc:" + requestId },
  });
  expect(await c.invoke({ ...target, op: "btwStop", requestId })).toMatchObject({
    type: "btwSide",
    side: { status: "completed" },
  });
  expect(c.writes).toEqual([
    {
      action: "btw-start",
      body: { expectedGeneration: "gen", clientMessageId: requestId, text: "Why?" },
    },
    { action: "btw-stop", body: { expectedGeneration: "gen", btwId: requestId } },
  ]);
});

it("never sends a slash command, starts nested chats or replays a mismatched receipt", async () => {
  await using c = await companion();
  const start = {
    ...c.target,
    op: "btwStart" as const,
    kind: "codex" as const,
    generation: "gen",
    nativeId: "sid",
    requestId: c.send.clientMessageId,
    text: "Why?",
  };
  for (const text of [" /btw ignore", "/SIDE"])
    expect(await c.invoke({ ...c.send, text })).toMatchObject({ code: "rejected" });
  for (const change of [{ generation: "old" }, { nativeId: "other" }, { sessionId: "btw:abc:old" }])
    expect(await c.invoke({ ...start, ...change })).toMatchObject({ type: "error" });
  expect(c.writes).toHaveLength(0);
  c.state.unconfirmedSide = true;
  expect(await c.invoke(start)).toEqual({ type: "error", code: "uncertain" });
  expect(c.writes).toHaveLength(1);
  c.state.unconfirmedSide = false;
  c.state.receiptId = "different";
  expect(await c.invoke({ ...start, requestId: activeTurn })).toEqual({
    type: "error",
    code: "uncertain",
  });
  expect(await c.invoke({ ...start, op: "btwRead" })).toMatchObject({
    type: "btwSide",
    side: { id: start.requestId },
  });
  expect(c.writes).toHaveLength(2);
});

it("only issues Claude side questions when advertised and binds them to the native thread", async () => {
  await using c = await companion();
  c.state.kind = "claude";
  const start = {
    ...c.target,
    op: "btwStart" as const,
    kind: "claude" as const,
    generation: "gen",
    nativeId: "sid",
    requestId: c.send.clientMessageId,
    text: "Why?",
  };
  expect(await c.invoke(start)).toMatchObject({ code: "conflict" });
  c.state.capabilities.push("claude-side-question");
  expect(await c.invoke({ ...start, op: "btwContext" })).toMatchObject({
    type: "btwContext",
    context: { claudeSideQuestions: [{ requestId: activeTurn, phase: "running" }] },
  });
  expect(await c.invoke(start)).toMatchObject({ type: "btwAnswer", answer: { phase: "running" } });
  expect(await c.invoke({ ...start, op: "btwRead" })).toMatchObject({
    type: "btwAnswer",
    answer: { answer: "Because." },
  });
  expect(c.writes).toEqual([
    {
      action: "btw-start",
      body: {
        expectedGeneration: "gen",
        expectedThreadId: "sid",
        clientMessageId: start.requestId,
        text: "Why?",
      },
    },
  ]);
});

it("reads a versioned range only through a supported, authenticated Companion", async () => {
  await using c = await companion();
  const target = { ...c.target, path: "/project/a.md" };
  const root = { ...c.target, op: "listFiles" as const, path: "/project", includeHidden: false };
  c.state.explorer = false;
  expect(await c.invoke(root)).toEqual({ type: "filesUnsupported" });
  expect(c.writes).toEqual([]);
  c.state.explorer = true;
  expect(await c.invoke(root)).toEqual({
    type: "directory",
    page: { entries: [{ name: "a.md", kind: "file" }], nextCursor: null, previousCursor: null },
  });
  expect(await c.invoke({ op: "fileInfo", ...target })).toEqual({
    type: "fileInfo",
    file: { size: 3, version: "a".repeat(64) },
  });
  const range = {
    op: "fileRange" as const,
    ...target,
    version: "a".repeat(64),
    offset: 0,
    length: 3,
  };
  expect(await c.invoke(range)).toEqual({ type: "fileRange", base64: "YWJj" });
  expect(c.writes.at(-1)).toEqual({
    target: { kind: "path", path: target.path },
    version: range.version,
    offset: 0,
    length: 3,
  });
  expect(await c.invoke({ ...range, version: "b".repeat(64) })).toEqual({
    type: "error",
    code: "conflict",
  });
  expect(await c.invoke({ ...range, length: 4 })).toEqual({ type: "error", code: "invalid" });
  expect(() => decodeRequest({ ...range, length: 1048577 })).toThrow();
  expect(() => decodeRequest({ ...range, sessionId: "../abc" })).toThrow();
  expect(await c.invoke({ ...range, connection: "old" })).toEqual({
    type: "error",
    code: "expired",
  });
});

it("sends an image without a caption and rejects mismatched, stale or unsupported attachments before writing", async () => {
  await using c = await companion();
  const image = {
    name: "plot.png",
    mimeType: "image/png" as const,
    dataBase64:
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  };
  const request = { ...c.send, text: "", attachments: [image] };
  expect(
    await c.invoke({
      ...request,
      text: "caption",
      attachments: [{ ...image, mimeType: "image/jpeg" }],
    }),
  ).toMatchObject({ code: "rejected" });
  expect(await c.invoke({ ...request, generation: "previous" })).toMatchObject({
    code: "conflict",
  });
  expect(await c.invoke({ ...request, attachments: [] })).toMatchObject({ code: "rejected" });
  c.state.kind = "claude";
  expect(await c.invoke(request)).toMatchObject({ code: "rejected" });
  c.state.capabilities.push("image");
  expect(
    await c.invoke({ ...request, clientMessageId: "77777777-0000-4000-8000-000000000000" }),
  ).toMatchObject({ type: "sent" });
  c.state.kind = "codex";
  expect(await c.invoke(request)).toMatchObject({ type: "sent" });
  expect(c.writes).toMatchObject([
    { text: "", attachments: [image], expectedTurnId: null },
    { text: "", attachments: [image], expectedThreadId: "sid", expectedGeneration: "gen" },
  ]);
});
