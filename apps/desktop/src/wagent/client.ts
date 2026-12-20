import {
  WagentCatalog,
  WagentDirectory,
  WagentFile,
  WagentBtwContext,
  WagentBtwAnswer,
  WagentBtwSide,
  type WagentBtwRequest,
  wagentBtwTarget,
  wagentBtwCommand,
  WagentCreated,
  WagentSessionOptions,
  WagentErrorCode,
  WagentDetail,
  WagentHistory,
  WagentProcessPage,
  WAGENT_PROCESS_PAGE_SIZE,
  WagentRuntimeOptions,
  wagentActions,
  wagentApprovalChoices,
  wagentQuestionResponse,
  wagentCanReview,
  wagentIsCodex,
  wagentImageLimit,
  WAGENT_IMAGE_COUNT,
  type WagentImage,
  wagentCanSend,
  type WagentRequest,
  type WagentResponse,
} from "@t3tools/contracts";
import * as NodeUtil from "node:util";
import * as Schema from "effect/Schema";
import { settingsOutcome, validSettings } from "./runtime.ts";

import type { WagentSession, WagentSessionStore } from "./session.ts";

const decodeCapabilities = Schema.decodeUnknownSync(
  Schema.Struct({ capabilities: Schema.Array(Schema.String) }),
);
const decodeDirectory = Schema.decodeUnknownSync(WagentDirectory);
const decodeFileInfo = Schema.decodeUnknownSync(WagentFile);
const decodeBtwSide = Schema.decodeUnknownSync(WagentBtwSide);
const decodeBtwAnswer = Schema.decodeUnknownSync(WagentBtwAnswer);
const decodeBtwContext = Schema.decodeUnknownSync(WagentBtwContext);
const decodeCatalog = Schema.decodeUnknownSync(WagentCatalog);
const decodeOptions = Schema.decodeUnknownSync(WagentSessionOptions);
const decodeCreated = Schema.decodeUnknownSync(WagentCreated);
const decodeStatus = Schema.decodeUnknownSync(
  Schema.Struct({
    requestId: Schema.String,
    action: Schema.Literal("create"),
    status: Schema.String,
    sessionId: Schema.optional(Schema.String),
    error: Schema.optional(Schema.String),
    effect: Schema.optional(Schema.String),
  }),
);
const sessionsPath = "/api/wagent/sessions";
const decodeDetail = Schema.decodeUnknownSync(WagentDetail);
const decodeProcess = Schema.decodeUnknownSync(WagentProcessPage);
const decodeHistory = Schema.decodeUnknownSync(WagentHistory);
const decodeReceipt = Schema.decodeUnknownSync(Schema.Struct({ turnId: Schema.NonEmptyString }));
const decodeSupplement = Schema.decodeUnknownSync(
  Schema.Struct({
    kind: Schema.Literal("native-supplement"),
    threadId: Schema.String,
    requestId: Schema.String,
    turnId: Schema.String,
    status: Schema.String,
    effect: Schema.optional(Schema.String),
    delivery: Schema.optional(Schema.String),
    actualTurnId: Schema.optional(Schema.String.check(Schema.isUUID())),
  }),
);
const decodeQueued = Schema.decodeUnknownSync(
  Schema.Struct({ queued: Schema.Struct({ id: Schema.NonEmptyString }) }),
);
const decodeRuntime = Schema.decodeUnknownSync(WagentRuntimeOptions);
const decodeResolution = Schema.decodeUnknownSync(
  Schema.Struct({
    interactionId: Schema.NonEmptyString,
    status: Schema.Literal("resolved"),
  }),
);
const decodeSetting = Schema.decodeUnknownSync(
  Schema.Struct({
    requestId: Schema.String,
    threadId: Schema.String,
    status: Schema.String,
    modelId: Schema.optional(Schema.String),
    permission: Schema.optional(Schema.String),
    effort: Schema.optional(Schema.String),
  }),
);
const decodeContext = Schema.decodeUnknownSync(
  Schema.Struct({ draftScope: Schema.NonEmptyString }),
);

type Failure = Extract<WagentResponse, { type: "error" }>;
type Connection = WagentSession & {
  id: string;
  scope: string;
  stop: AbortController;
  watch?: AbortController;
  hasExplorer?: boolean;
  responding: Set<string>;
};
class RequestFailed extends Schema.TaggedError<RequestFailed>()("WagentRequestFailed", {
  code: WagentErrorCode,
}) {}
const isRequestFailure = Schema.is(RequestFailed);
const requestFailed = (code: Failure["code"]) => new RequestFailed({ code });

function creationFailure(code: unknown) {
  switch (code) {
    case "ACCOUNT_UNAVAILABLE":
    case "AUTO_ACCOUNT_UNAVAILABLE":
    case "ACCOUNT_CONCURRENCY_LIMIT":
      return requestFailed("account");
    case "DIRECTORY_UNAVAILABLE":
      return requestFailed("directory");
    case "INVALID_REQUEST":
    case "INVALID_ORIGIN":
      return requestFailed("rejected");
    default:
      return requestFailed("createUnknown");
  }
}

function originOf(address: string) {
  if (!URL.canParse(address)) throw requestFailed("address");
  const url = new URL(address);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.pathname !== "/" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    /[\s\\]/u.test(address)
  )
    throw requestFailed("address");
  return url.origin;
}

async function request(
  client: Connection,
  path: string,
  body?: object,
  timeout = 15000,
  signal?: AbortSignal,
) {
  // oxlint-disable-next-line effecttsgo/global-fetch -- use Node response headers.getSetCookie and a cancelable Web Stream in Electron main
  const response = await fetch(client.origin + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    headers: {
      ...(body && { "Content-Type": "application/json", Origin: client.origin }),
      ...(client.cookie && { Cookie: client.cookie }),
      ...(client.scope && { "X-Wagent-Draft-Scope": client.scope }),
    },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.any([
      client.stop.signal,
      AbortSignal.timeout(timeout),
      ...(signal ? [signal] : []),
    ]),
  });
  if (!response.ok) {
    if (path === sessionsPath && response.status !== 401) {
      const value = await response.json();
      throw creationFailure(value?.error);
    }
    await response.body?.cancel();
    if (response.status === 401) throw requestFailed(client.cookie ? "expired" : "credentials");
    if (response.status === 409) throw requestFailed("conflict");
    if (response.status >= 400 && response.status < 500) throw requestFailed("rejected");
    throw requestFailed("unavailable");
  }
  return response;
}

async function createSession(
  client: Connection,
  input: Extract<WagentRequest, { op: "create" | "creationStatus" }>,
): Promise<WagentResponse> {
  const { requestId } = input;
  try {
    if (input.op === "create") {
      const { harness, ...params } = input.params;
      if (!params.cwd.trim() || (harness === "deepseek" && params.accountId === "auto"))
        throw requestFailed("rejected");
      const response = await request(
        client,
        sessionsPath,
        {
          requestId,
          ...params,
          ...(harness !== "codex" && { harness }),
        },
        60000,
      );
      return { type: "created", ...decodeCreated(await response.json()) };
    }
    const response = await request(client, "/api/wagent/requests/" + requestId);
    const receipt = decodeStatus(await response.json());
    if (receipt.requestId !== requestId) throw requestFailed("createUnknown");
    if (receipt.status === "failed") {
      // A failed launch can still leave a registered, recoverable session.
      if (receipt.error === "CREATE_FAILED" && receipt.sessionId)
        return { type: "created", ...decodeCreated({ ...receipt, status: "stopped" }) };
      if (receipt.effect === "notDispatched") return { type: "error", code: "rejected" };
      return { type: "error", code: creationFailure(receipt.error).code };
    }
    return { type: "created", ...decodeCreated(receipt) };
  } catch (error) {
    if (isRequestFailure(error) && (error.code === "expired" || input.op === "create")) throw error;
    return { type: "error", code: "createUnknown" };
  }
}

// Only fetch on an explicit reader action. Keep paths in JSON and credentials in Electron.
async function explore(
  client: Connection,
  input: Extract<WagentRequest, { op: "listFiles" | "fileInfo" | "fileRange" }>,
): Promise<WagentResponse> {
  if (!client.hasExplorer) {
    const response = await request(client, "/api/wagent/capabilities");
    const value = decodeCapabilities(await response.json());
    if (!value.capabilities.includes("file-explorer-v1")) return { type: "filesUnsupported" };
    client.hasExplorer = true;
  }
  const base = sessionsPath + "/" + encodeURIComponent(input.sessionId) + "/file-explorer/";
  const target = { kind: "path", path: input.path };
  if (input.op === "listFiles") {
    const response = await request(client, base + "list", {
      target,
      includeHidden: input.includeHidden,
      cursor: input.cursor,
    });
    return {
      type: "directory",
      page: decodeDirectory(await response.json()),
    };
  }
  if (input.op === "fileInfo") {
    const response = await request(client, base + "meta", { target });
    return { type: "fileInfo", file: decodeFileInfo(await response.json()) };
  }
  const { offset, length, version } = input;
  const response = await request(client, base + "range", { target, offset, length, version });
  if (
    response.headers.get("content-type")?.split(";")[0] !== "application/octet-stream" ||
    Number(response.headers.get("content-length")) !== length ||
    response.headers.has("content-encoding")
  ) {
    await response.body?.cancel();
    throw requestFailed("invalid");
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== length) throw requestFailed("invalid");
  return { type: "fileRange", base64: Buffer.from(bytes).toString("base64") };
}

async function catalog(client: Connection): Promise<WagentCatalog> {
  const response = await request(client, "/api/catalog");
  return decodeCatalog(await response.json());
}

const metadata = Schema.Struct({
  sessionId: Schema.String,
  nativeSessionId: Schema.NullOr(Schema.String),
  archived: Schema.Boolean,
  revision: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u)),
});
const decodeMetadata = Schema.decodeUnknownSync(metadata);
const decodeMetadataUpdate = Schema.decodeUnknownSync(
  Schema.Struct({
    requestId: Schema.String,
    sessionId: Schema.String,
    status: Schema.Literal("updated"),
    metadata,
  }),
);

async function setArchived(
  client: Connection,
  input: Extract<WagentRequest, { op: "archive" }>,
): Promise<WagentResponse> {
  const { sessionId, nativeId, archived, requestId } = input;
  if (sessionId.startsWith("btw:")) throw requestFailed("invalid");
  const path = sessionsPath + "/" + encodeURIComponent(sessionId) + "/metadata";
  const current = decodeMetadata(await (await request(client, path)).json());
  if (
    current.sessionId !== sessionId ||
    (nativeId !== undefined && current.nativeSessionId !== nativeId)
  )
    throw requestFailed("conflict");
  if (current.archived !== archived) {
    const response = await request(client, path, {
      requestId,
      expectedRevision: current.revision,
      patch: { archived },
    });
    const update = decodeMetadataUpdate(await response.json());
    if (
      update.requestId !== requestId ||
      update.sessionId !== sessionId ||
      update.metadata.sessionId !== sessionId ||
      update.metadata.nativeSessionId !== current.nativeSessionId ||
      update.metadata.archived !== archived
    )
      throw requestFailed("invalid");
  }
  return { type: "archiveUpdated" };
}

const sessionPath = (id: string) => "/api/nodes/wagent-local/sessions/" + encodeURIComponent(id);

async function processPage(client: Connection, input: Extract<WagentRequest, { op: "process" }>) {
  const { sessionId, turnId, groupId, revision, page } = input;
  const params = new URLSearchParams({
    revision,
    group: groupId,
    ...(page === "latestCommentary"
      ? { kinds: "commentary", tail: "1", limit: "1" }
      : { offset: String(page), limit: String(WAGENT_PROCESS_PAGE_SIZE) }),
  });
  const response = await request(
    client,
    sessionPath(sessionId) + "/turns/" + encodeURIComponent(turnId) + "/process?" + params,
  );
  const result = decodeProcess(await response.json());
  if (
    result.sessionId !== sessionId ||
    result.turnId !== turnId ||
    result.groupId !== groupId ||
    result.revision !== revision ||
    !result.entries.length ||
    result.offset + result.entries.length > result.total ||
    (page === "latestCommentary"
      ? result.offset !== result.total - 1 || result.entries[0]?.kind !== "commentary"
      : result.offset !== page)
  )
    throw requestFailed("conflict");
  return result;
}

async function detail(client: Connection, id: string) {
  const response = await request(client, sessionPath(id) + "?fresh=1");
  const value = decodeDetail(await response.json());
  if (value.id !== id) throw requestFailed("conflict");
  return value;
}

// One bounded wait per visible session. Events invalidate the snapshot; they never submit input.
async function watch(client: Connection, path: string, busy: boolean): Promise<WagentResponse> {
  client.watch?.abort();
  const controller = new AbortController();
  client.watch = controller;
  try {
    const response = await request(client, path, undefined, busy ? 4000 : 20000, controller.signal);
    const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
    if (!reader || !response.headers.get("content-type")?.startsWith("text/event-stream"))
      throw requestFailed("invalid");
    try {
      let tail = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return { type: "timeout" };
        tail += value;
        if (/(?:^|\n)event: *change\r?\n/u.test(tail)) return { type: "changed" };
        tail = tail.slice(-64);
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  } catch (error) {
    if (controller.signal.aborted || client.stop.signal.aborted) return { type: "closed" };
    if (error instanceof Error && error.name === "TimeoutError") return { type: "timeout" };
    throw error;
  } finally {
    if (client.watch === controller) delete client.watch;
  }
}

async function runtimeOptions(client: Connection, path: string, generation: string) {
  const response = await request(client, path + "/runtime-options");
  const options = decodeRuntime(await response.json());
  if (options.expectedGeneration !== generation) throw requestFailed("conflict");
  return options;
}

async function control(
  client: Connection,
  input: Extract<WagentRequest, { op: "control" | "runtime" }>,
  path: string,
): Promise<WagentResponse> {
  const current = await detail(client, input.sessionId);
  const allowed = wagentActions(current);
  if (
    current.wagentShared?.generation !== input.generation ||
    current.wagentNativeSessionId !== input.nativeId
  )
    throw requestFailed("conflict");
  if (input.op === "runtime") {
    if (!allowed.runtime) throw requestFailed("rejected");
    return { type: "runtime", options: await runtimeOptions(client, path, input.generation) };
  }
  const {
    change,
    requestId,
    generation: expectedGeneration,
    nativeId: expectedThreadId,
    turnId: expectedTurnId,
  } = input;
  if ((current.interaction?.activeTurnId ?? null) !== expectedTurnId)
    throw requestFailed("conflict");
  const target = { requestId, expectedGeneration, expectedThreadId, expectedTurnId };
  const url = path + "/" + change.kind;
  const post = async (body: object) => (await request(client, url, body)).json();
  if (change.kind === "run-settings") {
    if (
      !allowed.runtime ||
      !validSettings(await runtimeOptions(client, path, expectedGeneration), change.settings)
    )
      throw requestFailed("rejected");
  }
  try {
    if (change.kind === "run-settings") {
      const body = { ...target, settings: change.settings };
      const result = settingsOutcome(await post(body), body);
      return result === "applied" ||
        result === "nextTurn" ||
        result === "modeNextTurn" ||
        result === "permissionsNextTurn"
        ? { type: "controlled", result }
        : { type: "error", code: result };
    }
    if (change.kind === "respond") {
      const interactionId = change.approval.id;
      const item = current.interaction?.pending.find((p) => p.id === interactionId);
      if (
        !item ||
        !("kind" in item) ||
        !wagentCanReview(current, item) ||
        !NodeUtil.isDeepStrictEqual(item, change.approval)
      )
        throw requestFailed("conflict");
      const codex = wagentIsCodex(current);
      const response =
        item.kind === "userInput" && "answers" in change
          ? wagentQuestionResponse(current, item, change.answers)
          : item.kind !== "userInput" && "choice" in change
            ? wagentApprovalChoices(item, codex).find((c) => c.id === change.choice)?.response
            : null;
      if (!response) throw requestFailed("rejected");
      const receipt = decodeResolution(
        await post({
          ...(codex ? { expectedGeneration } : target),
          interactionId,
          response,
        }),
      );
      if (receipt.interactionId !== interactionId) throw requestFailed("controlUnknown");
      return { type: "controlled", result: "resolved" };
    }
    if (change.kind === "interrupt") {
      if (!expectedTurnId || !allowed.interrupt) throw requestFailed("conflict");
      const receipt = decodeReceipt(
        await post({
          turnId: expectedTurnId,
          ...(wagentIsCodex(current) ? { expectedGeneration, expectedThreadId } : target),
        }),
      );
      if (receipt.turnId !== expectedTurnId) throw requestFailed("controlUnknown");
      return { type: "controlled", result: "interrupted" };
    }
    const [field, enabled, choices] =
      change.kind === "set-model"
        ? (["modelId", allowed.model, current.wagentModelState?.availableModels] as const)
        : change.kind === "set-effort"
          ? (["effort", allowed.effort, current.wagentEffortState?.availableEfforts] as const)
          : ([
              "permission",
              allowed.permission,
              current.wagentPermissionState?.availablePermissions,
            ] as const);
    if (
      current.revision !== input.revision ||
      !enabled ||
      (change.kind === "set-permission" &&
        change.previousPermission !== current.wagentPermissionState?.currentPermission)
    )
      throw requestFailed("conflict");
    if (!choices?.some((item) => item.id === change.value)) throw requestFailed("rejected");
    const receipt = decodeSetting(
      await post({
        ...target,
        expectedRevision: input.revision,
        [field]: change.value,
        ...(change.kind === "set-permission" && { previousPermission: change.previousPermission }),
      }),
    );
    if (
      receipt.requestId !== requestId ||
      receipt.threadId !== expectedThreadId ||
      receipt.status !== "completed" ||
      receipt[field] !== change.value
    )
      throw requestFailed("controlUnknown");
    return { type: "controlled", result: "applied" };
  } catch (error) {
    if (isRequestFailure(error) && error.code !== "unavailable") throw error;
    return { type: "error", code: "controlUnknown" };
  }
}

async function temporaryChat(client: Connection, input: WagentBtwRequest): Promise<WagentResponse> {
  const { sessionId, generation, nativeId, kind } = input;
  if (sessionId.startsWith("btw:")) throw requestFailed("rejected");
  const path = sessionsPath + "/" + encodeURIComponent(sessionId) + "/btw";
  const matches = (side: typeof WagentBtwSide.Type) =>
    side.sessionId === sessionId && side.viewId === "btw:" + sessionId + ":" + side.id;
  if (input.op === "btwContext") {
    const response = await request(client, path + "-context?previews=1");
    const context = decodeBtwContext(await response.json());
    if (
      context.id !== sessionId ||
      !context.wagentShared.available ||
      context.wagentShared.generation !== generation ||
      (context.wagentKind ?? "codex") !== kind ||
      (kind === "claude" && context.wagentNativeSessionId !== nativeId) ||
      context.sides?.some((side) => !matches(side))
    )
      throw requestFailed("conflict");
    return { type: "btwContext", context };
  }
  const { requestId } = input;
  const read = input.op === "btwRead";
  if (!read) {
    if (
      input.op === "btwStart" &&
      (!input.text.trim() ||
        input.text.length > 128000 ||
        (kind === "claude" && Buffer.byteLength(input.text) > 32768))
    )
      throw requestFailed("rejected");
    const current = wagentBtwTarget(client.id, await detail(client, sessionId));
    if (
      current?.nativeId !== nativeId ||
      current.generation !== generation ||
      current.kind !== kind
    )
      throw requestFailed("conflict");
  }
  // Only Claude addresses the parent SDK thread. Codex owns an independent native branch.
  try {
    const response = read
      ? await request(client, path + "/" + encodeURIComponent(generation) + "/" + requestId)
      : await request(
          client,
          path + (input.op === "btwStart" ? "-start" : "-stop"),
          {
            expectedGeneration: generation,
            ...(kind === "claude" && { expectedThreadId: nativeId }),
            ...(input.op === "btwStart"
              ? { text: input.text, clientMessageId: requestId }
              : { btwId: requestId }),
          },
          30000,
        );
    const value = await response.json();
    if (kind === "claude") {
      const answer = decodeBtwAnswer(value);
      if (
        answer.requestId === requestId &&
        answer.parentKey === sessionId &&
        answer.generation === generation &&
        answer.nativeSessionId === nativeId
      )
        return { type: "btwAnswer", answer };
    } else {
      const side = decodeBtwSide(value);
      const open = side.status === "running" || side.status === "starting";
      if (
        side.id === requestId &&
        matches(side) &&
        (input.op === "btwStop" ? !open : side.clientMessageId === requestId)
      )
        return { type: "btwSide", side };
    }
    throw requestFailed("invalid");
  } catch (error) {
    if (
      read ||
      (isRequestFailure(error) && ["expired", "conflict", "rejected"].includes(error.code))
    )
      throw error;
    throw requestFailed("uncertain");
  }
}

function matchesImageType(data: Buffer, mimeType: WagentImage["mimeType"]) {
  switch (mimeType) {
    case "image/jpeg":
      return data.subarray(0, 3).toString("hex") === "ffd8ff";
    case "image/png":
      return data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    case "image/gif":
      return /^GIF8[79]a/u.test(data.toString("latin1", 0, 6));
    case "image/webp":
      return data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP";
  }
}

function validateImages(images: readonly WagentImage[], limit: number) {
  if (!limit || images.length > WAGENT_IMAGE_COUNT) throw requestFailed("rejected");
  let remaining = limit;
  for (const { dataBase64, mimeType } of images) {
    if (dataBase64.length > Math.ceil(remaining / 3) * 4) throw requestFailed("rejected");
    const data = Buffer.from(dataBase64, "base64");
    remaining -= data.length;
    if (
      remaining < 0 ||
      !matchesImageType(data, mimeType) ||
      data.toString("base64") !== dataBase64
    )
      throw requestFailed("rejected");
  }
}

async function send(
  client: Connection,
  input: Extract<WagentRequest, { op: "send" }>,
  path: string,
): Promise<WagentResponse> {
  if (
    wagentBtwCommand.test(input.text) ||
    (!input.text.trim() && !input.attachments?.length) ||
    Buffer.byteLength(input.text) > 256 * 1024
  )
    throw requestFailed("rejected");
  const current = await detail(client, input.sessionId);
  const { followUp } = input;
  const supplement = followUp?.action === "supplement";
  const external = !wagentIsCodex(current);
  if (input.attachments?.length) {
    if (followUp && external) throw requestFailed("rejected");
    validateImages(input.attachments, wagentImageLimit(current));
  }
  const checkRevision = !followUp || (external && followUp.action === "queue");
  if (
    (followUp
      ? !wagentActions(current)[followUp.action] ||
        current.interaction?.activeTurnId !== followUp.turnId
      : !wagentCanSend(current)) ||
    (checkRevision && current.revision !== input.revision) ||
    current.wagentShared?.generation !== input.generation ||
    (current.wagentNativeSessionId ?? null) !== input.nativeId
  )
    throw requestFailed("conflict");
  try {
    const response = await request(
      client,
      path + "/" + (supplement ? "steer" : (followUp?.action ?? "send")),
      {
        text: input.text,
        ...(input.attachments?.length && { attachments: input.attachments }),
        ...(supplement && { allowNextTurn: true }),
        clientMessageId: input.clientMessageId,
        ...(checkRevision && { expectedRevision: input.revision }),
        expectedGeneration: input.generation,
        ...(input.nativeId && { expectedThreadId: input.nativeId }),
        ...((followUp || external) && { expectedTurnId: followUp?.turnId ?? null }),
      },
      input.attachments?.length ? 120000 : 30000,
    );
    if (followUp?.action === "queue")
      return { type: "queued", id: decodeQueued(await response.json()).queued.id };
    if (supplement) {
      const receipt = decodeSupplement(await response.json());
      if (
        receipt.requestId !== input.clientMessageId ||
        receipt.turnId !== followUp.turnId ||
        receipt.threadId !== input.nativeId
      )
        throw requestFailed("uncertain");
      if (receipt.status === "failed" && receipt.effect === "notDispatched")
        throw requestFailed("rejected");
      if (
        receipt.status !== "completed" ||
        receipt.delivery !== "confirmed" ||
        !receipt.actualTurnId
      )
        throw requestFailed("uncertain");
      return { type: "sent", turnId: receipt.actualTurnId };
    }
    const { turnId } = decodeReceipt(await response.json());
    if (followUp && turnId !== followUp.turnId) throw requestFailed("uncertain");
    return { type: "sent", turnId };
  } catch (error) {
    if (isRequestFailure(error) && error.code !== "unavailable") throw error;
    return { type: "error", code: "uncertain" };
  }
}

export type WagentWebLogin = Pick<Connection, "id" | "origin" | "cookie" | "stop">;
export function createWagentClient(
  openWeb?: (login: WagentWebLogin, sessionId?: string) => Promise<void>,
  sessions?: WagentSessionStore,
) {
  let active: Connection | undefined;
  let enabled = true;
  let pending: AbortController | undefined;
  const disconnect = () => {
    sessions?.clear();
    pending?.abort();
    pending = undefined;
    const client = active;
    active = undefined;
    if (!client) return;
    // Abort the event stream and destroy any Companion windows before revoking the cookie.
    client.stop.abort();
    return request({ ...client, stop: new AbortController() }, "/auth/logout", {}, 5000);
  };

  const setEnabled = (value: boolean | undefined) => {
    // Unreadable settings block access but aren't a request to forget the login.
    enabled = value === true;
    if (value === false) void disconnect()?.catch(() => undefined);
  };

  function expire(client: Connection) {
    sessions?.clear();
    client.stop.abort();
    if (client === active) active = undefined;
  }

  async function connect(
    input: Extract<WagentRequest, { op: "login" | "restore" }>,
  ): Promise<WagentResponse> {
    // Reloading a renderer keeps the live handle. A cold start negotiates
    // a fresh draft scope at the origin bound to the encrypted cookie.
    const live = input.op === "restore" ? active : undefined;
    const auth = input.op === "login" ? input : (live ?? sessions?.read());
    if (!auth) return { type: "closed" };
    const client: Connection = live ?? {
      // oxlint-disable-next-line effecttsgo/crypto-random-uuid -- opaque per-login handle generated inside the Promise-based desktop client
      id: crypto.randomUUID(),
      origin: originOf(auth.origin),
      username: auth.username,
      cookie: "op" in auth ? "" : auth.cookie,
      scope: "",
      responding: new Set(),
      stop: new AbortController(),
    };
    if (!live) {
      pending?.abort();
      pending = client.stop;
    }
    try {
      if (input.op === "login") {
        const response = await request(client, "/auth/login", {
          username: input.username,
          password: input.password,
        });
        await response.body?.cancel();
        const cookie = response.headers
          .getSetCookie()
          .find((item) => item.startsWith("codex_hub_session="));
        if (!cookie || (/;\s*Secure(?:;|$)/iu.test(cookie) && !client.origin.startsWith("https:")))
          throw requestFailed("invalid");
        client.cookie = cookie.split(";")[0]!;
      }
      if (!live) {
        const context = await request(client, "/api/auth/context");
        client.scope = decodeContext(await context.json()).draftScope;
      }
      const projects = await catalog(client);
      if (client.stop.signal.aborted) throw requestFailed("expired");
      if (!live) active?.stop.abort();
      active = client;
      const { origin, username, cookie } = client;
      let rememberFailed = false;
      if (input.op === "login") {
        sessions?.clear();
        rememberFailed = Boolean(input.remember && !sessions?.save({ origin, username, cookie }));
      }
      return {
        type: "connected",
        origin,
        username,
        ...(rememberFailed && { rememberFailed }),
        connection: client.id,
        catalog: projects,
      };
    } catch (error) {
      if (
        input.op === "restore" &&
        !client.stop.signal.aborted &&
        isRequestFailure(error) &&
        error.code === "expired"
      )
        expire(client);
      throw error;
    } finally {
      if (pending === client.stop) pending = undefined;
    }
  }

  const dispatch = async (input: WagentRequest): Promise<WagentResponse> => {
    if (!enabled) return { type: "error", code: "unavailable" };
    try {
      if (input.op === "login" || input.op === "restore") return await connect(input);
      const client = active;
      if (!client || client.id !== input.connection) throw requestFailed("expired");
      if (input.op === "listFiles" || input.op === "fileInfo" || input.op === "fileRange")
        return await explore(client, input);
      if (input.op === "unwatch") {
        client.watch?.abort();
        return { type: "closed" };
      }
      if (input.op === "logout") {
        await disconnect();
        return { type: "closed" };
      }
      if (input.op === "catalog") return { type: "catalog", catalog: await catalog(client) };
      if (input.op === "archive") return await setArchived(client, input);
      if (input.op === "openWeb") {
        if (!openWeb) throw requestFailed("unavailable");
        await openWeb(client, input.sessionId);
        return { type: "webOpened" };
      }
      if (input.op === "options") {
        const query = new URLSearchParams();
        if (input.harness !== "codex") query.set("harness", input.harness);
        if (input.source) query.set("source", input.source);
        const response = await request(
          client,
          "/api/wagent/new-session-options" + (query.size ? "?" + query : ""),
        );
        return { type: "options", options: decodeOptions(await response.json()) };
      }
      if (input.op === "create" || input.op === "creationStatus")
        return await createSession(client, input);
      if (
        input.op === "btwContext" ||
        input.op === "btwStart" ||
        input.op === "btwStop" ||
        input.op === "btwRead"
      )
        return await temporaryChat(client, input);
      if (input.op === "process")
        return { type: "process", page: await processPage(client, input) };
      if (input.op === "detail")
        return { type: "detail", detail: await detail(client, input.sessionId) };
      if (
        input.op === "history" ||
        input.op === "watch" ||
        input.op === "send" ||
        input.op === "runtime" ||
        input.op === "control"
      ) {
        const path = sessionsPath + "/" + encodeURIComponent(input.sessionId);
        if (input.op === "control" && input.change.kind === "respond") {
          // Lock before the fresh read so concurrent clicks cannot both validate stale data.
          const key = JSON.stringify([input.sessionId, input.generation, input.change.approval.id]);
          if (client.responding.has(key)) throw requestFailed("conflict");
          client.responding.add(key);
          try {
            return await control(client, input, path);
          } finally {
            client.responding.delete(key);
          }
        }
        if (input.op === "runtime" || input.op === "control")
          return await control(client, input, path);
        if (input.op === "send") return await send(client, input, path);
        if (input.op === "watch")
          return await watch(
            client,
            path + "/events?generation=" + encodeURIComponent(input.generation),
            input.busy,
          );
        const response = await request(
          client,
          path + "/history?cursor=" + encodeURIComponent(input.cursor),
        );
        return {
          type: "history",
          history: decodeHistory(await response.json()),
        };
      }
      throw requestFailed("invalid");
    } catch (error) {
      if (
        isRequestFailure(error) &&
        error.code === "expired" &&
        input.op !== "login" &&
        input.op !== "restore" &&
        active?.id === input.connection
      ) {
        expire(active);
      }
      // Never forward raw HTTP, schema errors, credentials or transcript data to diagnostics.
      return {
        type: "error",
        code: isRequestFailure(error)
          ? error.code
          : Schema.isSchemaError(error) || error instanceof SyntaxError
            ? "invalid"
            : "unavailable",
      };
    }
  };
  return Object.assign(dispatch, { setEnabled });
}
