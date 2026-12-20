import "../../index.css";
import Sidebar from "../Sidebar";
import { projectCatalog } from "./adapter";
import type { WagentRequest, WagentResponse } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render, act, stubGlobal } from "../../../test/render";
import { Sidebar as SidebarFrame, SidebarProvider } from "../ui/sidebar";
import { WagentToggle } from "./WagentToggle";
import { WagentFiles } from "./WagentFiles";
import { PAGE_BYTES, decodeTextPage, textPageRange } from "../files/readerText";
import { WagentPage } from "./WagentPage";
import { __setClientSettingsForTests, getClientSettings } from "../../hooks/useSettings";
import {
  connectWagent,
  loginWagent,
  refreshCatalog,
  setWagentArchived,
  sendDraft,
  setDraft,
  organizeWagent,
  useWagent,
} from "./store";

function clipboardImage() {
  const data = new DataTransfer();
  data.items.add(
    new File(
      [
        Uint8Array.from(
          atob(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
          ),
          (c) => c.charCodeAt(0),
        ),
      ],
      "clip.png",
      { type: "image/png" },
    ),
  );
  return data;
}

function desktop(
  wagent: (input: WagentRequest) => Promise<WagentResponse>,
  showContextMenu?: (items: { id: string }[]) => Promise<string | null>,
) {
  const bridge = stubGlobal("desktopBridge", {
    wagent,
    showContextMenu,
    getClientSettings: () => DEFAULT_CLIENT_SETTINGS,
    setClientSettings: async () => {},
    getLocalEnvironmentBootstraps: () => [],
    getLocalEnvironmentEnabled: () => false,
  });
  return {
    [Symbol.dispose]() {
      bridge[Symbol.dispose]();
      useWagent.setState(useWagent.getInitialState(), true);
      localStorage.removeItem("wagent.origin");
    },
  };
}

async function expectWillMark(container: Element) {
  const mark = container.querySelector<HTMLImageElement>('img[src*="will-symbol"]');
  await expect.element(mark).toBeVisible();
  await expect.poll(() => mark?.naturalWidth).toBeGreaterThan(0);
}

async function renderPage(router = "/wagent") {
  await page.viewport(1120, 740);
  return render(
    <SidebarProvider>
      <SidebarFrame role="navigation" data-app-sidebar="">
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarFrame>
      <WagentPage />
    </SidebarProvider>,
    { router },
  );
}

it("keeps an uncertain send on the original session when switching conversations", async () => {
  const receipt = Promise.withResolvers<WagentResponse>();
  const sends: WagentRequest[] = [];
  let cancellations = 0;
  const catalog = {
    projects: [
      {
        id: "p",
        name: "Project",
        path: "/project",
        sessions: ["Alpha", "Beta"].map((id) => ({
          id,
          title: id,
          archived: false,
          wagentKind: "codex",
          wagentRuntime: { model: "gpt-5.4" },
          updatedAt: 1797210000,
        })),
      },
    ],
  };
  let remember: boolean | undefined;
  const wagent = async (input: WagentRequest): Promise<WagentResponse> => {
    if (input.op === "login") {
      remember = input.remember;
      return { type: "connected", connection: "conn", origin: input.origin, catalog };
    }
    if (input.op === "send") {
      sends.push(input);
      return receipt.promise;
    }
    if (input.op === "watch") return { type: "timeout" };
    if (input.op === "unwatch") {
      cancellations++;
      return { type: "closed" };
    }
    if (input.op === "detail")
      return {
        type: "detail",
        detail: {
          id: input.sessionId,
          title: input.sessionId,
          revision: "rev",
          wagentKind: "codex",
          wagentShared: { generation: "gen", available: true },
          interaction: { writable: true, state: "idle", pending: [] },
          turns: [
            {
              id: "test",
              status: "completed",
              timeline: [
                { kind: "user", id: "user", message: { text: `Question for ${input.sessionId}` } },
                {
                  kind: "assistant",
                  id: "reply",
                  message: { text: `Reply for ${input.sessionId}` },
                },
              ],
            },
          ],
        },
      };
    return { type: "catalog", catalog };
  };
  using _bridge = desktop(wagent);
  await using screen = await renderPage("/");
  const connect = screen.getByRole("button", { name: "Connect to WAgent" });
  await expectWillMark(connect.element());
  await userEvent.click(connect);
  await expect.poll(() => screen.router?.state.location.pathname).toBe("/wagent");
  await screen.getByLabelText("Server URL").fill("http://localhost:4173");
  await screen.getByLabelText("Password").fill("fixture");
  await userEvent.click(screen.getByRole("button", { name: "Connect", exact: true }));
  const open = (name: string) => userEvent.click(screen.getByRole("button", { name, exact: true }));
  await expect.element(screen.getByText("Reply for Alpha")).toBeInTheDocument();
  expect(remember).toBe(true);
  const editor = screen.getByRole("textbox", { name: "Message" });
  expect(screen.container.querySelector('[data-slot="composer-host"] .tiptap')).toBeTruthy();
  expect(screen.container.querySelectorAll("[data-thread-item]")).toHaveLength(2);
  expect(screen.container.querySelector(".messages-timeline-scroll")).toBeTruthy();
  const row = screen.getByRole("button", { name: /^Alpha/ }).element();
  await expectWillMark(row);
  const projectMark = row.querySelector<HTMLElement>('[data-slot="project-monogram"]')!;
  await expect.element(projectMark).toHaveTextContent("PT");
  expect(row.textContent).not.toContain("localhost:4173");
  expect(row.querySelectorAll('img[src*="will-symbol"]')).toHaveLength(1);
  const mark = row.querySelector<HTMLElement>('[aria-label="WAgent · localhost:4173"]')!;
  for (const element of [mark, mark.querySelector("img")!]) {
    const style = getComputedStyle(element);
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(style.boxShadow).toBe("none");
    expect(style.filter).toBe("none");
  }
  const name = screen.getByRole("button", { name: /^Alpha/ }).getByText("Project", { exact: true });
  const label = name.element().getBoundingClientRect();
  const project = projectMark.getBoundingClientRect();
  const source = mark.querySelector("img")!.getBoundingClientRect();
  expect(project.right).toBeLessThanOrEqual(label.left);
  expect(label.right).toBeLessThanOrEqual(source.left);
  expect(source.width).toBeLessThan(project.width);
  expect(source.top + source.height / 2).toBeCloseTo(project.top + project.height / 2, 0);
  await userEvent.hover(mark);
  await expect.element(page.getByText("WAgent · localhost:4173", { exact: true })).toBeVisible();
  await userEvent.unhover(mark);
  const header = screen.container.querySelector("[data-chat-header]")!;
  await expectWillMark(header);
  const projectLabel = header.querySelector<HTMLElement>('[data-slot="project-monogram"]')!;
  expect(projectLabel.textContent).toBe("PT");
  // A side-by-side notebook constrains just the chat, without changing the viewport.
  const canvas = screen.container.querySelector<HTMLElement>("[data-chat-canvas]")!;
  canvas.style.maxWidth = "352px";
  await expect.element(projectLabel.closest("li")).not.toBeVisible();
  await expect
    .element(header.querySelector<HTMLElement>('li[aria-hidden="true"]'))
    .not.toBeVisible();
  const title = header.querySelector("h2")!;
  await expect.element(title).toBeVisible();
  expect(title.textContent).toBe("Alpha");
  expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
  const bounds = canvas.getBoundingClientRect();
  for (const name of ["Attach images", "Submit message"]) {
    const control = screen.getByRole("button", { name, exact: true });
    await expect.element(control).toBeVisible();
    const rect = control.element().getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
    expect(rect.right).toBeLessThanOrEqual(bounds.right);
  }
  canvas.style.removeProperty("max-width");
  await expect.element(projectLabel).toBeVisible();
  const search = screen.getByRole("combobox", { name: "Search threads" });
  await search.fill("Beta");
  const result = screen.getByRole("option", { name: /^Beta/ });
  await expectWillMark(result.element());
  expect(result.element().querySelector('[data-slot="project-monogram"]')?.textContent).toBe("PT");
  await userEvent.click(result);
  await expect.element(screen.getByText("Reply for Beta")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /^Alpha/ }));
  await expect.element(screen.getByText("Reply for Alpha")).toBeInTheDocument();
  await editor.click();
  const data = clipboardImage();
  editor
    .element()
    .dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  await expect.element(screen.getByRole("img", { name: "clip.png" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Submit message" })).toBeEnabled();
  await userEvent.click(screen.getByRole("button", { name: "Remove image" }));
  await expect.element(screen.getByRole("button", { name: "Submit message" })).toBeDisabled();
  editor
    .element()
    .dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
  await expect.element(screen.getByRole("img", { name: "clip.png" })).toBeVisible();
  await editor.click();
  await userEvent.keyboard("first");
  await userEvent.keyboard("{Enter}{Enter}");
  await expect.poll(() => useWagent.getState().drafts.get("Alpha")?.status).toBe("sending");
  const beforeSwitch = cancellations;
  await userEvent.click(screen.getByRole("button", { name: /^Beta/ }));
  expect(cancellations).toBeGreaterThan(beforeSwitch);
  await expect.element(screen.getByText("Reply for Beta")).toBeInTheDocument();
  await editor.click();
  await expect.element(screen.getByRole("img", { name: "clip.png" })).not.toBeInTheDocument();
  await userEvent.keyboard("second");
  await act(async () => {
    receipt.resolve({ type: "error", code: "uncertain" });
    await receipt.promise;
  });
  await expect.element(editor).toHaveTextContent("second");
  const send = screen.getByRole("button", { name: "Submit message" });
  await expect.element(send).toBeEnabled();
  await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /^Alpha/ }));
  await expect.element(editor).toHaveTextContent("first");
  await expect.element(screen.getByText("Reply for Alpha")).toBeInTheDocument();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("Delivery is unconfirmed. Review the latest messages before sending again.");
  await expect.element(send).toBeDisabled();
  await open("I reviewed the conversation");
  await expect.element(send).toBeEnabled();
  await expect.element(screen.getByRole("img", { name: "clip.png" })).toBeVisible();
  expect(sends).toMatchObject([
    {
      op: "send",
      sessionId: "Alpha",
      text: "first",
      attachments: [
        { name: "clip.png", mimeType: "image/png", dataBase64: expect.stringMatching(/^iVBOR/u) },
      ],
    },
  ]);
});

it.each(["rejected", "uncertain"] as const)(
  "retains the local mark and draft when a send is %s",
  async (code) => {
    using _bridge = desktop(async () => ({ type: "error", code }));
    const session = { id: "A", title: "Draft", archived: false };
    useWagent.setState({
      connection: "test",
      selected: session.id,
      catalog: projectCatalog("test", {
        projects: [{ id: "p", name: "Sample", path: "/sample", sessions: [session] }],
      }),
    });
    const { thread } = useWagent.getState().catalog!.rows[0]!;
    organizeWagent(
      { environmentId: thread.environmentId, threadId: thread.id },
      { type: "settle" },
    );
    setDraft(session.id, { text: "unsent" });
    await sendDraft("test", {
      id: session.id,
      title: session.title,
      revision: "rev",
      turns: [],
      wagentShared: { available: true, generation: "g" },
      interaction: { writable: true, state: "idle", pending: [] },
    });
    expect(useWagent.getState().drafts.get(session.id)).toMatchObject({
      text: "unsent",
      error: code,
    });
    expect(!!useWagent.getState().marks.get(session.id)?.settledAt).toBe(true);
  },
);

it("restores once for both sidebar and page, retries an outage, and stays signed out after disconnect", async () => {
  const requests: string[] = [];
  using _bridge = desktop(async (input) => {
    requests.push(input.op);
    if (input.op === "restore") {
      if (requests.length === 1) return { type: "error", code: "unavailable" };
      return {
        type: "connected",
        origin: "https://example.test",
        username: "reader",
        connection: "restored",
        catalog: { projects: [] },
      };
    }
    return { type: "closed" };
  });
  await using screen = await renderPage();
  await expect
    .element(screen.getByRole("checkbox", { name: "Stay signed in on this device" }))
    .toBeChecked();
  expect(requests).toEqual(["restore"]);
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  await expect.element(screen.getByText("No active shared sessions.")).toBeVisible();
  expect(useWagent.getState().connection).toBe("restored");
  await userEvent.click(screen.getByRole("button", { name: "WAgent", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "Disconnect" }));
  await expect.element(screen.getByLabelText("Password")).toHaveValue("");
  expect(requests).toEqual(["restore", "restore", "logout"]);
});

it("offers drafts for copying after expiry and clears them on a new login", async () => {
  let remember: boolean | undefined;
  using _bridge = desktop(async (request) => {
    if (request.op !== "login") return { type: "error", code: "expired" };
    remember = request.remember;
    return {
      type: "connected",
      origin: request.origin,
      connection: "new",
      catalog: { projects: [] },
    };
  });
  useWagent.setState({
    connection: "old",
    drafts: new Map([["Alpha", { text: "private draft" }]]),
    selected: "Alpha",
  });
  await refreshCatalog("old");
  await using screen = await renderPage();
  await userEvent.click(screen.getByText("Copy your drafts before signing in again."));
  await expect.element(screen.getByLabelText("Alpha")).toHaveValue("private draft");
  await userEvent.click(screen.getByRole("checkbox", { name: "Stay signed in on this device" }));
  await screen.getByLabelText("Server URL").fill("https://example.test");
  await screen.getByLabelText("Password").fill("fixture");
  await userEvent.click(screen.getByRole("button", { name: "Connect", exact: true }));
  await expect.element(screen.getByText("No active shared sessions.")).toBeInTheDocument();
  expect(useWagent.getState().drafts.size).toBe(0);
  expect(useWagent.getState().selected).toBeNull();
  expect(remember).toBe(false);
  expect(localStorage.getItem("wagent.origin")).toEqual(JSON.stringify("https://example.test"));
  await userEvent.click(screen.getByRole("button", { name: "WAgent", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "Disconnect" }));
  await expect.element(screen.getByLabelText("Password")).toHaveValue("");
  expect(useWagent.getState().connection).toBeNull();
});

it("merges earlier turns only from the same history and keeps the latest version of a turn", async () => {
  const turn = (id: string, text: string) => ({
    id,
    status: "completed",
    timeline: [{ id, kind: "user" as const, message: { text } }],
  });
  using _bridge = desktop(async (request) => {
    if (request.op === "detail")
      return {
        type: "detail",
        detail: {
          id: "A",
          title: "A",
          revision: "r",
          wagentShared: { available: true, generation: "g" },
          interaction: { writable: true, state: "idle", pending: [] },
          wagentHistory: { sourceRevision: "current", olderCursor: "page-1" },
          turns: [turn("2", "Latest")],
        },
      };
    if (request.op === "history")
      return {
        type: "history",
        history:
          request.cursor === "page-1"
            ? {
                sourceRevision: "current",
                olderCursor: "page-2",
                turns: [turn("1", "Earlier"), turn("2", "Duplicate")],
              }
            : {
                sourceRevision: "replaced",
                olderCursor: null,
                turns: [turn("0", "Different conversation")],
              },
      };
    return { type: "closed" };
  });
  useWagent.setState({
    connection: "test",
    selected: "A",
    catalog: projectCatalog("test", {
      projects: [
        {
          id: "p",
          name: "Project",
          path: "/project",
          sessions: [{ id: "A", title: "A", archived: false }],
        },
      ],
    }),
  });
  await using screen = await renderPage();
  const loadMore = screen.getByRole("button", { name: "Load earlier turns" });
  await userEvent.click(loadMore);
  await expect.element(screen.getByText("Earlier")).toBeInTheDocument();
  await expect.element(screen.getByText("Latest")).toBeInTheDocument();
  await expect.element(screen.getByText("Duplicate")).not.toBeInTheDocument();
  const send = screen.getByRole("button", { name: "Submit message" });
  const editor = screen.getByRole("textbox", { name: "Message" });
  await editor.click();
  await userEvent.keyboard("draft");
  await expect.element(send).toBeEnabled();
  await userEvent.click(loadMore);
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("The session changed. Refresh and review it before sending.");
  await expect.element(screen.getByText("Different conversation")).not.toBeInTheDocument();
  await expect.element(send).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "WAgent", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "Refresh" }));
  await expect.element(send).toBeEnabled();
  await expect.element(editor).toHaveTextContent("draft");
  await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
});

it("loads omitted WAgent commentary and numbered steps only when expanded", async () => {
  const prefix = "正在检查".repeat(60);
  const full = prefix + "完整内容到这里结束。";
  let stale = false;
  const requests: WagentRequest[] = [];
  const group = { turnId: "run", groupId: "group", revision: "group-v1" };
  const session = { id: "progress-session", title: "Example", archived: false };
  using _bridge = desktop(async (input) => {
    if (input.op === "detail")
      return {
        type: "detail",
        detail: {
          ...session,
          revision: "session-v1",
          interaction: { state: "running", activeTurnId: "run", pending: [], writable: false },
          turns: [
            {
              id: "run",
              status: "running",
              currentStep: { commentary: prefix + "…", command: null },
              timeline: [
                { kind: "user", id: "u", message: { text: "Check" } },
                {
                  kind: "process",
                  id: group.groupId,
                  summary: { count: 2, kinds: ["commentary", "command"], revision: group.revision },
                },
              ],
            },
          ],
        },
      };
    if (input.op !== "process") return { type: "closed" };
    requests.push(input);
    const entries = [
      { kind: "commentary" as const, id: "c", text: stale ? "Different progress" : full },
    ];
    return {
      type: "process",
      page: {
        ...group,
        nodeId: "wagent-local",
        sessionId: "progress-session",
        offset: 0,
        total: input.page === 0 ? 2 : 1,
        entries:
          input.page === 0
            ? [...entries, { kind: "command", id: "d", command: "git status" }]
            : entries,
      },
    };
  });
  useWagent.setState({
    connection: "test",
    selected: session.id,
    catalog: projectCatalog("test", {
      projects: [{ id: "p", name: "Demo", path: "/demo", sessions: [session] }],
    }),
  });
  await using screen = await renderPage();
  const progress = screen.getByRole("button", { name: /^正在检查/ });
  await expect.element(progress).toBeVisible();
  expect(requests).toEqual([]);
  await userEvent.click(progress);
  await expect.element(screen.getByText(full, { exact: true })).toBeVisible();
  await userEvent.click(progress);
  await expect.element(screen.getByText(full, { exact: true })).not.toBeInTheDocument();
  const steps = screen.getByRole("button", { name: "2 steps" });
  await userEvent.click(steps);
  await expect.element(screen.getByText("git status")).toBeVisible();
  const list = screen.getByText("git status").element().closest("ol")!;
  expect(Array.from(list.children, (line) => line.textContent)).toEqual([full, "git status"]);
  await userEvent.click(steps);
  await expect.element(screen.getByText("git status")).not.toBeInTheDocument();
  expect(requests).toMatchObject([
    { ...group, sessionId: "progress-session", page: "latestCommentary" },
    { ...group, sessionId: "progress-session", page: 0 },
  ]);
  stale = true;
  await userEvent.click(progress);
  await expect.element(progress.getByRole("status")).toHaveTextContent("Full text unavailable");
  expect(progress.element().textContent).toContain(prefix);
  await expect.element(screen.getByText("Different progress")).not.toBeInTheDocument();
  await userEvent.click(progress);
});

it("sends once from the native composer and follows the shared turn until it completes", async () => {
  const progress =
    "对训练 submit，你的理解基本成立。单实验就是 N=1，批量就是 N>1。".repeat(4) +
    "我会核对现有单实验的结果。";
  const update = Promise.withResolvers<WagentResponse>();
  const sends: WagentRequest[] = [];
  let watching = false;
  let finished = false;
  using _bridge = desktop(async (input) => {
    if (input.op === "send") {
      sends.push(input);
      return { type: "sent", turnId: "run" };
    }
    if (input.op === "watch") {
      if (!input.busy) return { type: "timeout" };
      watching = true;
      return update.promise;
    }
    if (input.op !== "detail") return { type: "closed" };
    const running = sends.length > 0 && !finished;
    return {
      type: "detail",
      detail: {
        id: "A",
        title: "Remote session",
        revision: finished ? "3" : running ? "2" : "1",
        wagentShared: { available: true, generation: "g" },
        interaction: {
          writable: !running,
          state: running ? "running" : "idle",
          activeTurnId: running ? "run" : null,
          pending: [],
        },
        turns: sends.length
          ? [
              {
                id: "run",
                status: running ? "running" : "completed",
                ...(running && {
                  currentStep: { commentary: progress, command: null },
                }),
                timeline: [
                  {
                    kind: "user",
                    id: "u",
                    message: { text: "", attachments: [{ type: "image", name: "clip.png" }] },
                  },
                  ...(finished
                    ? [
                        {
                          kind: "assistant" as const,
                          id: "a",
                          message: { text: "All checks passed" },
                        },
                      ]
                    : []),
                ],
              },
            ]
          : [],
      },
    };
  });
  useWagent.setState({
    connection: "test",
    selected: "A",
    catalog: projectCatalog(
      "test",
      {
        projects: [
          {
            id: "p",
            name: "Sample",
            path: "/sample",
            sessions: [{ id: "A", title: "Remote session", archived: false, wagentKind: "codex" }],
          },
        ],
      },
      "https://companion.test",
    ),
  });
  await using screen = await renderPage();
  const editor = screen.getByRole("textbox", { name: "Message" });
  const send = screen.getByRole("button", { name: "Submit message" });
  await editor.click();
  await userEvent.keyboard("caption");
  const input = screen.container.querySelector<HTMLInputElement>('form input[type="file"]')!;
  const bad = new DataTransfer();
  bad.items.add(new File(["text"], "not-an-image.txt", { type: "text/plain" }));
  input.files = bad.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await expect
    .poll(() => screen.container.querySelector('[role="alert"]')?.textContent)
    .toContain("PNG, JPEG, GIF");
  await expect.element(send).toBeDisabled();
  await userEvent.keyboard("{Backspace>7/}");
  input.files = clipboardImage().files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await expect.element(screen.getByRole("img", { name: "clip.png" })).toBeVisible();
  const row = screen.getByRole("button", { name: /^Remote session/ });
  await userEvent.hover(row);
  await userEvent.click(row.getByRole("button", { name: "Settle thread" }));
  expect(!!useWagent.getState().marks.get("A")?.settledAt).toBe(true);
  await userEvent.click(send);
  await expect.element(screen.getByRole("img", { name: "clip.png" })).not.toBeInTheDocument();
  await expect.element(screen.getByText(/📎 clip.png/u)).toBeVisible();
  expect(useWagent.getState().drafts.get("A")?.images).toBeUndefined();
  const label = screen.getByText(progress);
  const toggle = screen.getByRole("button", { name: progress });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  const height = () => label.element().getBoundingClientRect().height;
  const collapsed = height();
  expect(label.element().scrollWidth).toBeGreaterThan(label.element().clientWidth);
  await userEvent.click(toggle);
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  expect(height()).toBeGreaterThan(collapsed);
  expect(label.element().scrollWidth).toBeLessThanOrEqual(label.element().clientWidth);
  await userEvent.keyboard("{Enter}");
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  expect(height()).toBe(collapsed);
  expect(!!useWagent.getState().marks.get("A")?.settledAt).toBe(false);
  await expect.poll(() => editor.element().textContent).toBe("");
  await editor.click();
  await userEvent.keyboard("Next draft{Enter}");
  await expect.element(send).toBeDisabled();
  expect(sends).toMatchObject([
    {
      sessionId: "A",
      text: "",
      attachments: [
        {
          mimeType: "image/png",
          name: "clip.png",
          dataBase64:
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
        },
      ],
      revision: "1",
      generation: "g",
    },
  ]);
  expect(watching).toBe(true);
  await act(async () => {
    finished = true;
    update.resolve({ type: "changed" });
    await update.promise;
  });
  await expect.element(screen.getByText("All checks passed")).toBeVisible();
  await expect.element(label).not.toBeInTheDocument();
  await expect.element(editor).toHaveTextContent("Next draft");
  await expect.element(send).toBeEnabled();
  expect(sends).toHaveLength(1);
});

it("shows the WAgent mark in folders and never redirects a removed session's draft", async () => {
  using stack = new DisposableStack();
  const settings = getClientSettings();
  stack.defer(() => __setClientSettingsForTests(settings));
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    boringSidebarEnabled: true,
    boringSidebarMultilineRows: false,
    sidebarRowLayout: {
      top: ["title:truncate", "spacer"],
      middle: ["projectIcon", "projectName", "time"],
      bottom: [
        "environment",
        "spacer",
        "terminals",
        "subagents",
        "pullRequest",
        "issues",
        "agents",
      ],
      hidden: ["branch"],
      keep: ["middle", "bottom"],
    },
  });
  const catalog = (ids: string[]) => ({
    projects: [
      {
        id: "p",
        name: "Sample",
        path: "/sample",
        sessions: ids.map((id) => ({
          id,
          title: id,
          archived: false,
          wagentWorkspace: "Team",
          wagentKind: "codex",
          updatedAt: 1_740_000_000,
        })),
      },
    ],
  });
  using _bridge = desktop(async (input) => {
    if (input.op === "catalog") return { type: "catalog", catalog: catalog(["Beta"]) };
    if (input.op === "detail")
      return {
        type: "detail",
        detail: {
          id: input.sessionId,
          title: input.sessionId,
          revision: "r",
          turns: [
            {
              id: "failed",
              status: "failed",
              timeline: [],
              errorMessage: "The request failed",
            },
          ],
        },
      };
    return { type: "closed" };
  });
  useWagent.setState({
    connection: "c",
    selected: "Alpha",
    catalog: projectCatalog("c", catalog(["Alpha", "Beta"])),
    drafts: new Map([["Alpha", { text: "Private draft" }]]),
  });
  await using screen = await renderPage();
  await expect.element(screen.getByText("The request failed")).toBeVisible();
  const alpha = screen.getByRole("button", { name: /^Alpha/ });
  await expect.element(alpha).toBeVisible();
  const folder = screen.container.querySelector("[data-project-folder]")!;
  await expectWillMark(folder);
  expect(folder).toHaveAccessibleName("Team");
  expect(folder.textContent).not.toContain("Sample");
  const folderName = screen
    .getByText("Team", { exact: true })
    .all()
    .find((label) => folder.contains(label.element()))!;
  expect(folder.querySelector(".lucide-chevron-down")!.getBoundingClientRect().right).toBeLessThan(
    folderName.element().getBoundingClientRect().left,
  );
  expect(
    alpha.element().querySelector('img[src*="will-symbol"],[data-slot="project-monogram"]'),
  ).toBeNull();
  const directory = alpha.getByText("Sample", { exact: true });
  await expect.element(directory).toBeVisible();
  const childTitle = alpha.getByText("Alpha", { exact: true });
  const projectIcon = folder.querySelector('[data-slot="project-monogram"]')!;
  expect(childTitle.element().getBoundingClientRect().left).toBeCloseTo(
    projectIcon.getBoundingClientRect().left,
    0,
  );
  expect(parseFloat(getComputedStyle(directory.element()).fontSize)).toBeLessThan(
    parseFloat(getComputedStyle(childTitle.element()).fontSize),
  );
  // With fixed heights the provider used to sit alone on a third line in every group.
  const info = directory.element().getBoundingClientRect();
  const provider = alpha
    .element()
    .querySelector('[data-slot="sidebar-agents"]')!
    .getBoundingClientRect();
  expect(provider.width).toBeGreaterThan(0);
  const time = alpha
    .getByText(/^\d+d$/)
    .element()
    .getBoundingClientRect();
  expect(time.left).toBeGreaterThan(info.right);
  expect(provider.left).toBeGreaterThan(time.right);
  expect(provider.top + provider.height / 2).toBeCloseTo(info.top + info.height / 2, 0);
  const card = alpha.element().getBoundingClientRect();
  expect(provider.right).toBeLessThanOrEqual(card.right);
  expect(card.bottom - info.bottom).toBeLessThan(info.height);
  const item = alpha.element().closest("[data-thread-item]")!;
  expect(getComputedStyle(item).containIntrinsicSize).toBe(`auto ${card.height}px`);
  await userEvent.hover(alpha);
  await expect.element(page.getByText("/sample", { exact: true })).toBeVisible();
  await userEvent.unhover(alpha);
  await act(async () => {
    await refreshCatalog("c");
  });
  await expect.element(screen.getByText("Choose a thread")).toBeVisible();
  expect(useWagent.getState().selected).toBeNull();
  (screen.getByRole("button", { name: /^Beta/ }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => screen.getByRole("textbox", { name: "Message" }).element().textContent)
    .toBe("");
  expect(useWagent.getState().drafts.get("Alpha")?.text).toBe("Private draft");
  const { thread } = useWagent.getState().catalog!.rows[0]!;
  await act(async () => {
    organizeWagent(
      { environmentId: thread.environmentId, threadId: thread.id },
      { type: "pin", orderKey: "a" },
    );
  });
  const pin = screen.getByRole("button", { name: /^Beta/ });
  await expect.element(pin.getByText("Team / Sample", { exact: true })).toBeVisible();
  expect(
    pin.element().closest("[data-sidebar-section]")?.getAttribute("data-sidebar-section"),
  ).toBe("pinned");
  await expectWillMark(pin.element());
  // Outside the project the original three-line layout still applies.
  const pinnedProvider = pin.element().querySelector('[data-slot="sidebar-agents"]')!;
  expect(pinnedProvider.getBoundingClientRect().top).toBeGreaterThan(
    pin.getByText("Team / Sample", { exact: true }).element().getBoundingClientRect().bottom,
  );
  await userEvent.hover(pin);
  await expect.element(page.getByText("Beta, Team / Sample", { exact: true })).toBeVisible();
  expect(pin.element().querySelector('[data-slot="project-monogram"]')?.textContent).toBe("SE");
  await pin.getByRole("button", { name: "Unpin thread" }).click();
  await expect.element(pin.getByText("Sample", { exact: true })).toBeVisible();
  expect(pin.element().getAttribute("data-sidebar-parent")).toMatch(/^folder:/);
});

it("collapses a workgroup even when its only thread is open, without closing the conversation", async () => {
  using stack = new DisposableStack();
  const settings = getClientSettings();
  stack.defer(() => __setClientSettingsForTests(settings));
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: true });
  const session = { id: "s", title: "Review", archived: false, wagentWorkspace: "Harness" };
  const catalog = { projects: [{ id: "p", name: "Repo", path: "/repo", sessions: [session] }] };
  using _bridge = desktop(async (input) => {
    if (input.op === "catalog") return { type: "catalog", catalog };
    if (input.op === "detail")
      return {
        type: "detail",
        detail: {
          ...session,
          revision: "r",
          turns: [
            {
              id: "t",
              status: "completed",
              timeline: [{ kind: "assistant", id: "reply", message: { text: "Review complete" } }],
            },
          ],
        },
      };
    return { type: "closed" };
  });
  useWagent.setState({
    connection: "c",
    selected: session.id,
    catalog: projectCatalog("c", catalog),
  });
  await using screen = await renderPage();
  const sidebar = screen.getByRole("navigation", { name: "", exact: true });
  const folder = sidebar.getByRole("button", { name: /^Harness/ });
  const row = sidebar.getByRole("button", { name: /^Review/ });
  const reply = screen.getByText("Review complete", { exact: true });
  await expect.element(reply).toBeVisible();
  await expect.element(row).toBeVisible();
  await expect.element(row).toHaveAttribute("aria-current", "page");
  await folder.click();
  await expect.element(folder).toHaveAttribute("aria-expanded", "false");
  await expect.element(row).not.toBeInTheDocument();
  await expect.element(folder.getByText("1", { exact: true })).toBeVisible();
  await expect.element(reply).toBeVisible();
  await folder.click();
  await expect.element(folder).toHaveAttribute("aria-expanded", "true");
  await expect.element(row).toBeVisible();
  await expect.element(row).toHaveAttribute("aria-current", "page");
});

it("keeps a shelf with only WAgent rows, preserves drafts and wakes on new remote activity", async () => {
  let updatedAt = 1700000000;
  const catalog = () => ({
    projects: [
      {
        id: "p",
        name: "Remote",
        path: "/remote",
        sessions: [{ id: "only", title: "Only remote", archived: false, updatedAt }],
      },
    ],
  });
  using _bridge = desktop(async (input) =>
    input.op === "catalog" ? { type: "catalog", catalog: catalog() } : { type: "closed" },
  );
  useWagent.setState({
    connection: "c",
    catalog: projectCatalog("c", catalog()),
    drafts: new Map([["only", { text: "keep me" }]]),
  });
  await using screen = await renderPage();
  const row = screen.getByRole("button", { name: /Only remote/ });
  await userEvent.hover(row);
  await userEvent.click(row.getByRole("button", { name: "Settle thread" }));
  const shelf = screen.container.querySelector<HTMLElement>('[data-sidebar-row="shelf:settled"]')!;
  await expect.element(shelf).toBeVisible();
  if (shelf.getAttribute("aria-expanded") === "false") await userEvent.click(shelf);
  await expect.element(row).toHaveAttribute("data-sidebar-parent", "shelf:settled");
  await userEvent.click(shelf);
  await expect.element(row).not.toBeInTheDocument();
  await act(async () => {
    await refreshCatalog("c");
  });
  await expect.element(row).not.toBeInTheDocument();
  updatedAt++;
  await act(async () => {
    await refreshCatalog("c");
  });
  await expect.element(row).toBeVisible();
  expect(useWagent.getState().drafts.get("only")?.text).toBe("keep me");
  expect(useWagent.getState().marks.get("only")?.settledAt).toBeNull();
});

it("uses the native title and row menus for pin, unpin, snooze and rename", async () => {
  const actions = ["pin", "unpin", "rename", "snooze"];
  using _bridge = desktop(
    async () => ({ type: "closed" }),
    async (items) => {
      const action = actions.shift()!;
      const item = items.find((candidate) => candidate.id === action);
      expect(item).toBeDefined();
      if (action === "snooze")
        return (item as { children?: { id: string }[] })?.children?.[0]?.id ?? null;
      return action;
    },
  );
  useWagent.setState({
    connection: "test",
    selected: "s",
    catalog: projectCatalog("test", {
      projects: [
        {
          id: "p",
          name: "Repo",
          path: "/repo",
          sessions: [{ id: "s", title: "Remote task", archived: false }],
        },
      ],
    }),
  });
  await using screen = await renderPage();
  const header = screen.getByRole("button", { name: "Thread actions for Remote task" });
  const row = screen.getByRole("button", { name: /^Remote task/ });
  await userEvent.click(header);
  await expect.element(row.getByRole("button", { name: "Unpin thread" })).toBeVisible();
  await userEvent.click(header);
  await expect.element(row.getByRole("button", { name: "Unpin thread" })).not.toBeInTheDocument();
  await userEvent.click(header);
  const title = screen.container.querySelector("[data-chat-header] input")!;
  await userEvent.fill(title, "Local alias");
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("button", { name: /^Local alias/ })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Thread actions for Local alias" }));
  await expect.poll(() => useWagent.getState().marks.get("s")?.snoozedUntil).toBeTruthy();
  expect(actions).toHaveLength(0);
});

it("opens the first shared session from the sidebar, then reuses its remote context from the header", async () => {
  const requests: WagentRequest[] = [];
  const catalog = {
    projects: [
      {
        id: "remote",
        name: "Remote",
        path: "/repo",
        sessions: [{ id: "first", title: "Research", archived: false, wagentKind: "deepseek" }],
      },
    ],
  };
  const options = {
    defaultCwd: "/demo",
    defaultAccountId: "auto",
    harnesses: ["codex", "deepseek"],
    workspaces: [{ id: "team", name: "Team" }],
    accounts: [],
  };
  const availableAccounts = [
    { id: "personal", name: "Personal", available: true, harness: "deepseek" },
    { id: "will", name: "Will", available: true, harness: "deepseek" },
  ];
  const accounts = Promise.withResolvers<WagentResponse>();
  using _bridge = desktop(async (input) => {
    requests.push(input);
    if (input.op === "options") {
      if (input.source)
        return {
          type: "options",
          options: {
            ...options,
            defaultCwd: "/repo",
            defaultAccountId: "will",
            accounts: availableAccounts,
          },
        };
      if (input.harness === "deepseek") return accounts.promise;
      return { type: "options", options };
    }
    if (input.op === "create") return { type: "created", sessionId: "first", status: "starting" };
    if (input.op === "catalog") return { type: "catalog", catalog };
    if (input.op === "detail")
      return {
        type: "detail",
        detail: { id: input.sessionId, title: "Research", revision: "r", turns: [] },
      };
    return { type: "closed" };
  });
  useWagent.setState({
    connection: "c",
    origin: "https://demo.test",
    catalog: projectCatalog("c", { projects: [] }),
  });
  await using screen = await renderPage("/");
  const sidebar = screen.getByRole("navigation");
  await userEvent.click(sidebar.getByRole("button", { name: "New WAgent session" }));
  const dialog = page.getByRole("dialog");
  const create = dialog.getByRole("button", { name: "Create and open" });
  const cwd = dialog.getByLabelText("Remote directory");
  await expect.element(cwd).toHaveValue("/demo");
  await cwd.fill("/repo");
  await dialog.getByLabelText("Session name").fill("Research");
  await userEvent.click(dialog.getByText("Permissions", { exact: true }));
  await userEvent.click(dialog.getByRole("combobox", { name: "Approval policy" }));
  await userEvent.click(page.getByRole("option", { name: "Never ask" }));
  await userEvent.click(dialog.getByRole("combobox", { name: "Agent" }));
  await userEvent.click(page.getByRole("option", { name: "DeepSeek" }));
  await expect.element(create).toBeDisabled();
  accounts.resolve({
    type: "options",
    options: {
      ...options,
      defaultAccountId: "",
      accounts: availableAccounts,
    },
  });
  const account = dialog.getByRole("combobox", { name: "Account" });
  await expect.element(account).toBeEnabled();
  await expect.element(create).toBeDisabled();
  await expect.element(dialog.getByRole("alert")).not.toBeInTheDocument();
  await userEvent.click(account);
  await userEvent.click(page.getByRole("option", { name: "Will" }));
  await expect.element(create).toBeEnabled();
  await userEvent.click(create);
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(sidebar.getByRole("button", { name: /^Research/ })).toBeVisible();
  await expect.poll(() => screen.router?.state.location.pathname).toBe("/wagent");
  await expect.element(screen.getByRole("textbox", { name: "Message" })).toBeVisible();
  expect(useWagent.getState().selected).toBe("first");
  expect(requests.filter((r) => r.op === "create")).toEqual([
    {
      op: "create",
      connection: "c",
      requestId: expect.any(String),
      params: {
        cwd: "/repo",
        harness: "deepseek",
        accountId: "will",
        workspaceId: "team",
        name: "Research",
      },
    },
  ]);
  await userEvent.click(screen.getByRole("button", { name: "WAgent", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "New WAgent session" }));
  await expect.element(cwd).toHaveValue("/repo");
  await expect.element(account).toHaveTextContent("Will");
  await expect.element(create).toBeEnabled();
  expect(requests.filter((r) => r.op === "options").at(-1)).toMatchObject({
    source: "first",
    harness: "deepseek",
  });
  await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(requests.filter((r) => r.op === "create")).toHaveLength(1);
});

it("recovers a lost creation through its receipt, even after reopening, without a second launch", async () => {
  const writes: Extract<WagentRequest, { op: "create" }>[] = [];
  const checks: WagentRequest[] = [];
  let reads = 0;
  using _bridge = desktop(async (input) => {
    if (input.op === "options")
      return { type: "options", options: { accounts: [], workspaces: [], defaultCwd: "/repo" } };
    if (input.op === "create") {
      writes.push(input);
      throw new Error("reply lost");
    }
    if (input.op === "creationStatus") {
      checks.push(input);
      return { type: "created", sessionId: "recovered", status: "completed" };
    }
    if (input.op === "catalog" && !reads++) return { type: "error", code: "unavailable" };
    if (input.op === "catalog")
      return {
        type: "catalog",
        catalog: {
          projects: [
            {
              id: "p",
              name: "Project",
              path: "/repo",
              sessions: [
                { id: "other", title: "Other", archived: false, updatedAt: 100 },
                { id: "recovered", title: "Recovered", archived: false },
              ],
            },
          ],
        },
      };
    return { type: "closed" };
  });
  useWagent.setState({
    connection: "c",
    origin: "https://demo.test",
    catalog: projectCatalog("c", { projects: [] }),
  });
  await using screen = await renderPage();
  const open = screen.getByRole("main").getByRole("button", { name: "New WAgent session" });
  await userEvent.click(open);
  const dialog = page.getByRole("dialog");
  await userEvent.click(dialog.getByRole("button", { name: "Create and open" }));
  await expect
    .element(dialog.getByRole("alert"))
    .toHaveTextContent(
      "Creation is unconfirmed. Check the request before creating another session.",
    );
  await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  await userEvent.click(open);
  const check = dialog.getByRole("button", { name: "Check status" });
  await userEvent.click(check);
  await expect.element(dialog.getByText(/Session created/)).toBeVisible();
  await userEvent.click(check);
  await expect.element(dialog).not.toBeInTheDocument();
  expect(useWagent.getState().selected).toBe("recovered");
  expect(writes).toHaveLength(1);
  expect(checks).toEqual([
    { op: "creationStatus", connection: "c", requestId: expect.any(String) },
  ]);
  expect(checks[0]).toMatchObject({
    requestId: writes[0]?.requestId,
  });
});

it("changes a running model with compatible effort, preserves text and opens the same Web session", async () => {
  const session = { id: "active", title: "Research", archived: false, wagentKind: "codex" };
  const catalog = { projects: [{ id: "p", name: "Example", path: "/repo", sessions: [session] }] };
  const writes: WagentRequest[] = [];
  using stack = new DisposableStack();
  const previous = getClientSettings();
  stack.defer(() => __setClientSettingsForTests(previous));
  __setClientSettingsForTests({ ...previous, threadDetailsItems: { usage: true, context: true } });
  let settings = { model: "small", effort: "low" };
  using _bridge = desktop(async (input) => {
    if (input.op === "detail")
      return {
        type: "detail",
        detail: {
          ...session,
          revision: "rev",
          turns: [],
          wagentShared: { generation: "g", available: true },
          wagentNativeSessionId: "thread",
          wagentContextRemaining: 68,
          wagentRuntime: {
            weeklyQuota: {
              status: "available",
              remainingPercent: 39,
              resetsAt: null,
              stale: false,
              refreshFailed: false,
            },
          },
          interaction: {
            activeTurnId: "turn",
            state: "running",
            writable: false,
            canSteer: true,
            pending: [],
            settings,
          },
        },
      };
    if (input.op === "runtime")
      return {
        type: "runtime",
        options: {
          expectedGeneration: "g",
          liveSettings: { protocol: 1, thread: "supported", turn: "unknown" },
          models: [
            {
              id: "a",
              model: "small",
              displayName: "Small",
              defaultReasoningEffort: "low",
              supportedReasoningEfforts: [{ id: "low" }],
            },
            {
              id: "b",
              model: "large",
              displayName: "Large",
              defaultReasoningEffort: "high",
              supportedReasoningEfforts: [{ id: "high" }, { id: "max" }],
            },
          ],
        },
      };
    if (input.op === "control") {
      writes.push(input);
      settings = { model: "large", effort: "max" };
      return { type: "controlled", result: "nextTurn" };
    }
    if (input.op === "openWeb") {
      writes.push(input);
      return { type: "webOpened" };
    }
    if (input.op === "catalog") return { type: "catalog", catalog };
    return { type: "closed" };
  });
  useWagent.setState({
    connection: "conn",
    selected: session.id,
    catalog: projectCatalog("conn", catalog),
  });
  setDraft(session.id, { text: "keep this" });
  await using screen = await renderPage();
  const button = screen.getByRole("button", { name: "Model and reasoning" });
  await expect.element(button.getByText("small")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Toggle thread details panel" }));
  const details = screen.getByRole("complementary", { name: "Thread details" });
  await expect.element(details.getByText("39%")).toBeVisible();
  await expect.element(details.getByText("68%")).toBeVisible();
  const modifier = navigator.platform.includes("Mac") ? "Meta" : "Control";
  await userEvent.keyboard(`{${modifier}>}{Shift>}b{/Shift}{/${modifier}}`);
  await expect.element(details).not.toBeInTheDocument();
  await userEvent.click(button);
  const dialog = page.getByRole("dialog");
  await userEvent.click(dialog.getByRole("combobox", { name: "Model", exact: true }));
  await userEvent.click(page.getByRole("option", { name: "Large" }));
  const effort = dialog.getByRole("combobox", { name: "Reasoning effort" });
  await expect.element(effort).toHaveTextContent("high");
  await userEvent.click(effort);
  await userEvent.click(page.getByRole("option", { name: "max" }));
  await userEvent.click(dialog.getByRole("button", { name: "Save", exact: true }));
  await expect.element(screen.getByText("Saved for the next turn.")).toBeVisible();
  await expect.element(button.getByText("large")).toBeVisible();
  await expect.element(button.getByText("max")).toBeVisible();
  expect(useWagent.getState().drafts.get(session.id)?.text).toBe("keep this");
  await userEvent.click(screen.getByRole("button", { name: "WAgent", exact: true }));
  await userEvent.click(page.getByRole("menuitem", { name: "Open WAgent Web" }));
  expect(writes).toMatchObject([
    {
      op: "control",
      sessionId: "active",
      nativeId: "thread",
      turnId: "turn",
      generation: "g",
      change: { kind: "run-settings", settings: { model: "large", effort: "max" } },
    },
    { op: "openWeb", sessionId: "active", connection: "conn" },
  ]);
});

it("steers and queues from the editor without redirecting either input to a new turn", async () => {
  const sends: WagentRequest[] = [];
  const session = { id: "remote", title: "Working", archived: false };
  using _bridge = desktop(async (input) => {
    if (input.op === "detail")
      return {
        type: "detail",
        detail: {
          ...session,
          revision: "rev",
          turns: [],
          wagentShared: { generation: "g", available: true },
          wagentNativeSessionId: "thread",
          interaction: {
            writable: false,
            state: "running",
            activeTurnId: "original",
            canSteer: true,
            pending: [],
          },
        },
      };
    if (input.op === "send") {
      sends.push(input);
      return input.followUp?.action === "queue"
        ? { type: "queued", id: "later" }
        : { type: "sent", turnId: "original" };
    }
    return { type: "closed" };
  });
  useWagent.setState({
    connection: "conn",
    selected: session.id,
    catalog: projectCatalog("conn", {
      projects: [{ id: "p", name: "Sample", path: "/repo", sessions: [session] }],
    }),
  });
  await using screen = await renderPage();
  const editor = screen.getByRole("textbox", { name: "Message" });
  await editor.click();
  await userEvent.keyboard("now{Enter}");
  await expect.poll(() => sends.length).toBe(1);
  await expect.poll(() => editor.element().textContent).toBe("");
  await editor.click();
  const mod = navigator.platform.includes("Mac") ? "Meta" : "Control";
  await userEvent.keyboard(`later{${mod}>}{Enter}{/${mod}}`);
  await expect.poll(() => sends.length).toBe(2);
  expect(sends).toMatchObject([
    { text: "now", followUp: { action: "steer", turnId: "original" } },
    { text: "later", followUp: { action: "queue", turnId: "original" } },
  ]);
});

it("re-reads Antigravity reasoning choices after switching models and saves against the new revision", async () => {
  const session = { id: "existing", title: "Research", archived: false, wagentKind: "antigravity" };
  const writes: WagentRequest[] = [];
  using _bridge = desktop(async (input) => {
    if (input.op === "detail")
      return {
        type: "detail",
        detail: {
          ...session,
          revision: "r" + writes.length,
          turns: [],
          wagentShared: { available: true, generation: "g" },
          wagentNativeSessionId: "native",
          wagentCapabilities: ["send", "set-model", "set-effort"],
          wagentModelState: {
            currentModelId: writes.length ? "m2" : "m1",
            availableModels: [
              { id: "m1", label: "Small" },
              { id: "m2", label: "Pro" },
            ],
          },
          wagentEffortState: {
            currentEffort: writes.length > 1 ? "max" : "low",
            availableEfforts: [
              { id: "low", label: "Low" },
              ...(writes.length ? [{ id: "max", label: "Maximum" }] : []),
            ],
          },
          interaction: { state: "idle", writable: true, pending: [] },
        },
      };
    if (input.op === "control") {
      writes.push(input);
      return { type: "controlled", result: "applied" };
    }
    if (input.op === "runtime") writes.push(input);
    return { type: "closed" };
  });
  useWagent.setState({
    connection: "conn",
    selected: session.id,
    catalog: projectCatalog("conn", {
      projects: [{ id: "p", name: "Sample", path: "/repo", sessions: [session] }],
    }),
  });
  await using screen = await renderPage();
  const button = screen.getByRole("button", { name: "Model and reasoning" });
  const dialog = page.getByRole("dialog");
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  const reasoning = dialog.getByRole("combobox", { name: "Reasoning effort" });
  await userEvent.click(button);
  await userEvent.click(dialog.getByRole("combobox", { name: "Model", exact: true }));
  await userEvent.click(page.getByRole("option", { name: "Pro", exact: true }));
  await expect.element(reasoning).toBeDisabled();
  await userEvent.click(save);
  await expect.element(button.getByText("Pro", { exact: true })).toBeVisible();
  await userEvent.click(button);
  await userEvent.click(reasoning);
  await userEvent.click(page.getByRole("option", { name: "Maximum" }));
  await userEvent.click(save);
  await expect.element(button.getByText("Maximum")).toBeVisible();
  expect(writes).toMatchObject([
    { op: "control", revision: "r0", change: { kind: "set-model", value: "m2" } },
    { op: "control", revision: "r1", change: { kind: "set-effort", value: "max" } },
  ]);
});

it("answers a running WAgent follow-up in place without sending or clearing the chat draft", async () => {
  const session = { id: "running", title: "Research", archived: false, wagentKind: "codex" };
  const catalog = { projects: [{ id: "p", name: "Demo", path: "/repo", sessions: [session] }] };
  const shared = { header: "", isSecret: false, isOther: true };
  const item = {
    kind: "userInput",
    id: "async-question",
    threadId: "thread",
    turnId: "turn",
    createdAt: 1234,
    title: "Codex 的追问",
    isBlocking: false,
    questions: [
      {
        ...shared,
        id: "q1",
        question: "How many runs?",
        options: [
          { label: "One", description: "" },
          { label: "A batch", description: "" },
        ],
      },
      { ...shared, id: "q2", question: "Which dataset?", options: null },
    ],
  } as const;
  const writes: WagentRequest[] = [];
  using _bridge = desktop(async (input) => {
    if (input.op === "detail")
      return {
        type: "detail",
        detail: {
          ...session,
          revision: "r",
          turns: [],
          wagentShared: { generation: "g", available: true },
          wagentNativeSessionId: "thread",
          interaction: {
            state: "running",
            activeTurnId: "turn",
            writable: false,
            canSteer: true,
            pending: writes.length ? [] : [item],
          },
        },
      };
    if (input.op === "control" || input.op === "openWeb" || input.op === "send") {
      writes.push(input);
      return { type: "controlled", result: "resolved" };
    }
    return { type: "closed" };
  });
  useWagent.setState({
    connection: "c",
    selected: session.id,
    catalog: projectCatalog("c", catalog),
  });
  setDraft(session.id, { text: "Next task" });
  await using screen = await renderPage();
  const submit = screen.getByRole("button", { name: "Submit answers" });
  await expect.element(submit).toBeDisabled();
  await expect
    .element(screen.getByRole("button", { name: "Review in WAgent Web" }))
    .not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "A batch" }));
  await expect.element(submit).toBeDisabled();
  await userEvent.fill(screen.getByRole("textbox", { name: "Which dataset?" }), "Dataset A");
  await expect.element(screen.getByRole("button", { name: "Skip questions" })).toBeDisabled();
  expect(writes).toEqual([]);
  await userEvent.click(submit);
  await expect.element(submit).not.toBeInTheDocument();
  expect(writes).toMatchObject([
    {
      op: "control",
      sessionId: session.id,
      turnId: "turn",
      change: { kind: "respond", approval: item, answers: [["A batch"], ["Dataset A"]] },
    },
  ]);
  await expect
    .element(screen.getByRole("textbox", { name: "Message" }))
    .toHaveTextContent("Next task");
});

it("keeps command review and permission changes separate in a waiting WAgent session", async () => {
  const session = { id: "waiting", title: "Research", archived: false, wagentKind: "codex" };
  const catalog = { projects: [{ id: "p", name: "Demo", path: "/repo", sessions: [session] }] };
  const approval = {
    kind: "commandApproval",
    id: "approval",
    threadId: "thread",
    turnId: "turn",
    createdAt: 1234,
    title: "Review command",
    description: "Read the current branch?",
    command: "git branch --show-current",
    cwd: "/repo",
    decisions: ["accept", "cancel"],
  } as const;
  const writes: WagentRequest[] = [];
  let resolved = false;
  const settings = {
    permissionProfile: ":workspace",
    approvalPolicy: { granular: { sandbox_approval: true, rules: true, mcp_elicitations: false } },
    approvalsReviewer: "user",
  };
  using _bridge = desktop(async (input) => {
    if (input.op === "detail")
      return {
        type: "detail",
        detail: {
          ...session,
          revision: "r",
          turns: [],
          wagentShared: { generation: "g", available: true },
          wagentNativeSessionId: "thread",
          interaction: {
            state: resolved ? "running" : "waiting",
            writable: false,
            activeTurnId: "turn",
            settings,
            pending: resolved ? [{ id: "unknown-form" }] : [approval],
          },
        },
      };
    if (input.op === "runtime")
      return {
        type: "runtime",
        options: {
          expectedGeneration: "g",
          models: [],
          currentSettings: settings,
          liveSettings: { protocol: 1, thread: "supported", turn: "unknown" },
          permissionProfiles: [
            { id: ":workspace", allowed: true },
            { id: ":read-only", allowed: true },
            { id: ":danger-full-access", allowed: false },
          ],
          allowedApprovalPolicies: ["on-request", "untrusted"],
          availableApprovalReviewers: ["user", "auto_review"],
          allowedApprovalsReviewers: ["user"],
        },
      };
    if (input.op === "control") {
      writes.push(input);
      if (input.change.kind === "respond") {
        resolved = true;
        return { type: "controlled", result: "resolved" };
      }
      return { type: "controlled", result: "nextTurn" };
    }
    if (input.op === "openWeb" || input.op === "send") writes.push(input);
    if (input.op === "catalog") return { type: "catalog", catalog };
    return { type: "closed" };
  });
  useWagent.setState({
    connection: "conn",
    selected: session.id,
    catalog: projectCatalog("conn", catalog),
  });
  setDraft(session.id, { text: "draft" });
  await using screen = await renderPage();
  await expect.element(screen.getByText(approval.command)).toBeVisible();
  await expect.element(screen.getByText(approval.description)).toBeVisible();
  await expect.element(screen.getByText("Read-only", { exact: true })).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "Review in WAgent Web" }))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "Decline", exact: true }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Decline and stop turn" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Permissions" }));
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByRole("combobox", { name: "Reviewer" })).toBeDisabled();
  await userEvent.click(dialog.getByRole("combobox", { name: "Sandbox" }));
  await expect.element(page.getByRole("option", { name: "Full access" })).not.toBeInTheDocument();
  await userEvent.click(page.getByRole("option", { name: "Read-only" }));
  expect(writes).toEqual([]);
  await userEvent.click(dialog.getByRole("button", { name: "Save", exact: true }));
  await expect.element(screen.getByText("Saved for the next turn.")).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]?.op === "control" && writes[0].change).toEqual({
    kind: "run-settings",
    settings: { permissionProfile: ":read-only" },
  });
  await userEvent.click(screen.getByRole("button", { name: "Allow", exact: true }));
  await expect.element(screen.getByText(approval.command)).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Review in WAgent Web" })).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[1]).toMatchObject({
    op: "control",
    sessionId: session.id,
    generation: "g",
    turnId: "turn",
    change: { kind: "respond", approval, choice: "accept" },
  });
  expect(useWagent.getState().drafts.get(session.id)?.text).toBe("draft");
});

it("turns off shared sessions, including the current route and a late login, until a fresh sign-in", async () => {
  await page.viewport(1120, 740);
  using stack = new DisposableStack();
  const previous = getClientSettings();
  stack.defer(() => __setClientSettingsForTests(previous));
  __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
  const pending = Promise.withResolvers<WagentResponse>();
  const login = {
    type: "connected",
    connection: "old",
    origin: "https://one.test",
    catalog: {
      projects: [
        {
          id: "remote",
          name: "Lab",
          path: "/lab",
          sessions: [{ id: "shared", title: "Remote only", archived: false }],
        },
      ],
    },
  } as const;
  const requests: string[] = [];
  using _desktop = desktop(async (request) => {
    requests.push(request.op);
    return request.op === "login" ? pending.promise : { type: "closed" };
  });
  await connectWagent(login, "reader");
  useWagent.setState({ selected: null });
  setDraft("shared", { text: "keep this" });
  setDraft("sending", { text: "do not retry", status: "sending" });
  const inFlight = loginWagent({
    op: "login",
    origin: login.origin,
    username: "reader",
    password: "test",
  });
  await using screen = await render(
    <SidebarProvider>
      <SidebarFrame role="navigation" data-app-sidebar="">
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarFrame>
      <div className="w-96 shrink-0">
        <WagentToggle />
      </div>
      <WagentPage />
    </SidebarProvider>,
    { router: "/wagent" },
  );
  const toggle = screen.getByRole("switch", { name: "Shared sessions" });
  await expect.element(screen.getByRole("button", { name: /^Remote only/ })).toBeVisible();
  await userEvent.click(toggle);
  await expect.element(toggle).not.toBeChecked();
  await expect.poll(() => screen.router?.state.location.pathname).toBe("/");
  expect(screen.container.textContent).not.toMatch(
    /WAgent|one\.test|Remote only|Companion|keep this/,
  );
  expect(screen.container.querySelector('img[src*="will-symbol"],input[name="origin"]')).toBeNull();
  expect(useWagent.getState().catalog).toBeNull();
  expect(useWagent.getState().drafts.size).toBe(0);
  expect(getClientSettings().wagentEnabled).toBe(false);
  await userEvent.click(toggle);
  await expect.element(toggle).toBeChecked();
  await act(async () => {
    pending.resolve(login);
    await inFlight;
  });
  expect(useWagent.getState().connection).toBeNull();
  expect(requests).toEqual(["login"]);
  await expect.element(screen.getByRole("button", { name: "Connect to WAgent" })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "Connect to WAgent" })).toBeVisible();
  expect(screen.container.querySelector('textarea[aria-label="shared"]')).toBeNull();
  await act(() => connectWagent({ ...login, connection: "new" }, "reader"));
  expect(useWagent.getState().drafts.get("shared")?.text).toBe("keep this");
  expect(useWagent.getState().drafts.get("sending")).toMatchObject({
    text: "do not retry",
    status: "uncertain",
  });
  await userEvent.click(toggle);
  await expect.element(toggle).not.toBeChecked();
  await userEvent.click(toggle);
  await expect.element(toggle).toBeChecked();
  await act(() => connectWagent({ ...login, connection: "other" }, "another-reader"));
  expect(useWagent.getState().drafts.size).toBe(0);
});

it("groups by workgroup across directories, isolates shared paths and prefills the most recent directory", async () => {
  using stack = new DisposableStack();
  const settings = getClientSettings();
  stack.defer(() => __setClientSettingsForTests(settings));
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: false });
  const workspaces = [
    { id: "a", name: "Alpha" },
    { id: "b", name: "Beta" },
  ];
  const catalog = {
    wagentWorkspaces: workspaces,
    projects: [
      {
        id: "p",
        name: "Repo",
        path: "/repo",
        sessions: workspaces.map((w) => ({
          id: w.id,
          title: "Session " + w.id,
          archived: false,
          wagentWorkspaceId: w.id,
          updatedAt: 1700000000,
        })),
      },
      {
        id: "other",
        name: "Training",
        path: "/training",
        sessions: [
          {
            id: "c",
            title: "Session c",
            archived: false,
            wagentWorkspaceId: "b",
            updatedAt: 1700001000,
          },
        ],
      },
    ],
  };
  using _bridge = desktop(async (input) => {
    if (input.op === "options")
      return {
        type: "options",
        options: { workspaces, defaultCwd: "/default", defaultWorkspaceId: "a", accounts: [] },
      };
    if (input.op === "catalog") return { type: "catalog", catalog };
    if (input.op === "detail")
      return {
        type: "detail",
        detail: { id: input.sessionId, title: "Example", revision: "r", turns: [] },
      };
    return { type: "closed" };
  });
  useWagent.setState({ connection: "c", catalog: projectCatalog("c", catalog), selected: "b" });
  await using screen = await renderPage();
  const sidebar = screen.getByRole("navigation", { name: "", exact: true });
  const projects = sidebar.getByRole("combobox", { name: /^Projects/ });
  await projects.click();
  await page.getByRole("switch", { name: "Group by project" }).click();
  await page.getByLabelText("Search projects", { exact: true }).fill("training");
  await expect.element(page.getByRole("option", { name: /^Alpha/ })).not.toBeInTheDocument();
  await page.getByRole("option", { name: /^Beta/ }).click();
  const beta = sidebar.getByRole("button", { name: "New thread in Beta" });
  await expect.element(beta).toBeInTheDocument();
  await expect.element(sidebar.getByRole("button", { name: /^Session a/ })).not.toBeInTheDocument();
  const session = (id: string) =>
    sidebar.getByRole("button", { name: new RegExp("^Session " + id) });
  await expect.element(session("b").getByText("Repo", { exact: true })).toBeVisible();
  await expect.element(session("c").getByText("Training", { exact: true })).toBeVisible();
  const folderNames = () =>
    Array.from(sidebar.element().querySelectorAll("[data-project-folder]"), (node) =>
      node.getAttribute("aria-label"),
    );
  await expect.poll(folderNames).toEqual(["Beta"]);
  const betaHeader = sidebar.getByRole("button", { name: "Beta", exact: true });
  const parent = betaHeader.element().getAttribute("data-sidebar-row");
  expect(parent).toMatch(/^folder:/);
  for (const id of ["b", "c"])
    expect(session(id).element().getAttribute("data-sidebar-parent")).toBe(parent);
  await userEvent.hover(session("b"));
  await expect.element(page.getByText("/repo", { exact: true })).toBeVisible();
  await userEvent.unhover(session("b"));
  await projects.click();
  await userEvent.keyboard("{Shift>}");
  await page.getByRole("option", { name: /^Alpha/ }).click();
  await userEvent.keyboard("{/Shift}{Escape}");
  await expect
    .element(sidebar.getByRole("button", { name: "New thread in Alpha" }))
    .toBeInTheDocument();
  await expect.element(beta).toBeInTheDocument();
  await expect.poll(folderNames).toEqual(["Alpha", "Beta"]);
  const alphaHeader = sidebar.getByRole("button", { name: "Alpha", exact: true });
  await expect.element(alphaHeader.getByText("Alpha", { exact: true })).toBeVisible();
  await expect.element(betaHeader.getByText("Beta", { exact: true })).toBeVisible();
  await alphaHeader.click();
  await expect.element(session("a")).not.toBeInTheDocument();
  await expect.element(session("b")).toBeVisible();
  await expect.element(session("c")).toBeVisible();
  await beta.click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByLabelText("Remote directory")).toHaveValue("/training");
  await expect
    .element(dialog.getByRole("combobox", { name: "Workgroup" }))
    .toHaveTextContent("Beta");
});

it.each([false, true])(
  "uses a legacy workgroup by name only when unambiguous (duplicate %s)",
  async (duplicate) => {
    using stack = new DisposableStack();
    const settings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(settings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: true });
    const workspaces = [
      { id: "a", name: "Default" },
      { id: "b", name: "Team" },
    ];
    if (duplicate) workspaces.push({ id: "c", name: "Team" });
    const catalog = {
      projects: [
        {
          id: "p",
          name: "Repo",
          path: "/repo",
          sessions: [{ id: "legacy", title: "Original", archived: false, wagentWorkspace: "Team" }],
        },
      ],
    };
    using _bridge = desktop(async (input) => {
      if (input.op === "options")
        return {
          type: "options",
          options: { workspaces, defaultCwd: "/default", defaultWorkspaceId: "a", accounts: [] },
        };
      if (input.op === "catalog") return { type: "catalog", catalog };
      return { type: "closed" };
    });
    useWagent.setState({ connection: "c", catalog: projectCatalog("c", catalog) });
    await using screen = await renderPage();
    await screen.getByRole("button", { name: "New thread in Team" }).click();
    const dialog = page.getByRole("dialog");
    const picker = dialog.getByRole("combobox", { name: "Workgroup" });
    const create = dialog.getByRole("button", { name: "Create and open", exact: true });
    if (duplicate) {
      await expect
        .element(dialog.getByRole("alert"))
        .toHaveTextContent("Workgroup unavailable. Choose another workgroup.");
      await expect.element(create).toBeDisabled();
      await picker.click();
      await page.getByRole("option", { name: "Team · c" }).click();
    }
    await expect.element(picker).toHaveTextContent(duplicate ? "Team · c" : "Team");
    await expect.element(create).toBeEnabled();
  },
);

function temporaryFixture(kind = "codex", questions = false) {
  const session = { id: "main", title: "Main", archived: false, wagentKind: kind };
  const catalog = { projects: [{ id: "p", name: "Sample", path: "/repo", sessions: [session] }] };
  const shared = { generation: "g", available: true };
  useWagent.setState({
    connection: "conn",
    selected: "main",
    catalog: projectCatalog("conn", catalog),
  });
  const requests: WagentRequest[] = [];
  const bridge = desktop(async (input) => {
    if (input.op === "catalog") return { type: "catalog", catalog };
    if (input.op === "detail") {
      const child = input.sessionId !== "main";
      return {
        type: "detail",
        detail: {
          ...session,
          id: input.sessionId,
          revision: "r",
          turns: [],
          wagentShared: shared,
          ...(child && {
            wagentBtw: { parentId: "main", id: input.sessionId.slice("btw:main:".length) },
          }),
          ...(questions && { wagentCapabilities: ["claude-side-question"] }),
          wagentNativeSessionId: child ? "child" : "parent",
          interaction: {
            writable: child,
            state: child ? "idle" : "running",
            activeTurnId: child ? null : "busy",
            canSteer: true,
            pending: [],
          },
        },
      };
    }
    const side = {
      id: "saved",
      sessionId: "main",
      viewId: "btw:main:saved",
      question: "Existing question",
      status: "running" as const,
    };
    if (input.op === "btwContext")
      return {
        type: "btwContext",
        context: {
          id: "main",
          wagentShared: shared,
          ...(questions
            ? { wagentKind: "claude", wagentNativeSessionId: "parent", claudeSideQuestions: [] }
            : { sides: [side] }),
        },
      };
    if (input.op === "watch" || input.op === "unwatch") return { type: "closed" };
    requests.push(input);
    if (questions && (input.op === "btwStart" || input.op === "btwRead"))
      return {
        type: "btwAnswer",
        answer: {
          parentKey: "main",
          generation: "g",
          nativeSessionId: "parent",
          requestId: input.requestId,
          question: "Why?",
          ...(input.op === "btwStart"
            ? { phase: "running" }
            : { phase: "completed", answer: "Because." }),
        },
      };
    if (input.op === "btwStart") return { type: "error", code: "uncertain" };
    if (input.op === "btwRead")
      return {
        type: "btwSide",
        side: {
          ...side,
          id: input.requestId,
          clientMessageId: input.requestId,
          question: "Why?",
          viewId: "btw:main:" + input.requestId,
        },
      };
    if (input.op === "btwStop") return { type: "btwSide", side: { ...side, status: "completed" } };
    if (input.op === "send") return { type: "sent", turnId: "follow" };
    return { type: "closed" };
  });
  return { ...bridge, requests };
}

it("continues and ends only the selected branch, retaining the parent draft", async () => {
  using fixture = temporaryFixture();
  setDraft("main", { text: "Keep this" });
  await using screen = await renderPage();
  const open = screen.getByRole("button", { name: "Temporary chat", exact: true });
  await open.click();
  await page.getByRole("button", { name: "Existing question" }).click();
  const editor = screen.getByRole("textbox", { name: "Message" });
  await expect.poll(() => editor.element().textContent).toBe("");
  await editor.click();
  await userEvent.keyboard("more{Enter}");
  await expect.poll(() => fixture.requests.length).toBe(1);
  expect(fixture.requests[0]).toMatchObject({
    op: "send",
    sessionId: "btw:main:saved",
    nativeId: "child",
    text: "more",
  });
  await screen.getByRole("button", { name: "Back to main chat" }).click();
  await expect.poll(() => editor.element().textContent).toBe("Keep this");
  await open.click();
  await page.getByRole("button", { name: "Existing question" }).click();
  await screen.getByRole("button", { name: "End temporary chat" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "End temporary chat" }).click();
  await expect.element(open).toBeVisible();
  expect(fixture.requests).toHaveLength(2);
  expect(fixture.requests[1]).toMatchObject({
    op: "btwStop",
    sessionId: "main",
    requestId: "saved",
    nativeId: "parent",
  });
  expect(useWagent.getState().drafts.get("main")?.text).toBe("Keep this");
});

it("checks an unconfirmed /btw by ID after reopening, without replay or steering", async () => {
  using fixture = temporaryFixture();
  await using screen = await renderPage();
  const editor = screen.getByRole("textbox", { name: "Message" });
  await editor.click();
  await userEvent.keyboard("/btw Why?{Enter}");
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByLabelText("Temporary question")).toHaveValue("Why?");
  await dialog.getByRole("button", { name: "Start temporary chat" }).click();
  await expect.element(dialog.getByText(/Delivery is unconfirmed/)).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await screen.getByRole("button", { name: "Temporary chat", exact: true }).click();
  await dialog.getByRole("button", { name: "Check status" }).click();
  await expect.element(screen.getByRole("button", { name: "Back to main chat" })).toBeVisible();
  expect(fixture.requests).toMatchObject([
    { op: "btwStart", sessionId: "main", text: "Why?" },
    { op: "btwRead", sessionId: "main" },
  ]);
  expect(new Set(fixture.requests.map((r) => "requestId" in r && r.requestId)).size).toBe(1);
  await screen.getByRole("button", { name: "Back to main chat" }).click();
  await expect.poll(() => editor.element().textContent).toBe("");
  await editor.click();
  await userEvent.keyboard("/side Another{Enter}");
  await expect.element(dialog.getByLabelText("Temporary question")).toHaveValue("Another");
});

it("keeps unsupported side questions out of the main chat", async () => {
  using fixture = temporaryFixture("claude");
  await using screen = await renderPage();
  const editor = screen.getByRole("textbox", { name: "Message" });
  await editor.click();
  await userEvent.keyboard("/btw Hello{Enter}");
  await expect.element(screen.getByText(/Temporary chat is unavailable/)).toBeVisible();
  expect(fixture.requests).toEqual([]);
  expect(editor.element().textContent).toBe("/btw Hello");
});

it("reads the advertised Claude question without opening a Codex branch or overwriting the main draft", async () => {
  using fixture = temporaryFixture("claude", true);
  setDraft("main", { text: "Keep me" });
  await using screen = await renderPage();
  await screen.getByRole("button", { name: "Temporary chat", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabelText("Temporary question").fill("Why?");
  await dialog.getByRole("button", { name: "Ask Claude" }).click();
  await expect.element(dialog.getByRole("button", { name: "Cancel question" })).toBeVisible();
  await expect.element(dialog.getByText("Because."), { timeout: 5000 }).toBeVisible();
  expect(fixture.requests).toMatchObject([
    { op: "btwStart", kind: "claude", text: "Why?" },
    { op: "btwRead", sessionId: "main" },
  ]);
  expect(new Set(fixture.requests.map((r) => "requestId" in r && r.requestId)).size).toBe(1);
  expect(useWagent.getState().side).toBeNull();
  expect(useWagent.getState().drafts.get("main")?.text).toBe("Keep me");
});

it("keeps a newer slash command when checking a previous question from the toolbar", async () => {
  using fixture = temporaryFixture();
  await using screen = await renderPage();
  await screen.getByRole("button", { name: "Temporary chat", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabelText("Temporary question").fill("From toolbar");
  await dialog.getByRole("button", { name: "Start temporary chat" }).click();
  await expect.element(dialog.getByText(/Delivery is unconfirmed/)).toBeVisible();
  await userEvent.keyboard("{Escape}");
  const editor = screen.getByRole("textbox", { name: "Message" });
  await editor.click();
  await userEvent.keyboard("/btw Later{Enter}");
  await expect.element(dialog.getByLabelText("Temporary question")).toHaveValue("From toolbar");
  await dialog.getByRole("button", { name: "Edit anyway" }).click();
  await dialog.getByRole("button", { name: "Start temporary chat" }).click();
  await dialog.getByRole("button", { name: "Check status" }).click();
  await screen.getByRole("button", { name: "Back to main chat" }).click();
  await expect.poll(() => editor.element().textContent).toBe("/btw Later");
  expect(fixture.requests).toMatchObject([
    { op: "btwStart", text: "From toolbar" },
    { op: "btwStart", text: "From toolbar" },
    { op: "btwRead" },
  ]);
});

it("opens only the selected Companion’s remote Markdown via details and the reader shortcut", async () => {
  const session = { id: "files", title: "Remote", archived: false };
  const catalog = { projects: [{ id: "p", name: "Example", path: "/repo", sessions: [session] }] };
  const reads: WagentRequest[] = [];
  const body = "# Remote report";
  using _bridge = desktop(async (input) => {
    if (input.op === "catalog") return { type: "catalog", catalog };
    if (input.op === "detail")
      return { type: "detail", detail: { ...session, revision: "rev", turns: [] } };
    if (input.op === "listFiles") {
      reads.push(input);
      return {
        type: "directory",
        page: {
          entries: [{ name: "Report.md", kind: "file" }],
          previousCursor: null,
          nextCursor: null,
        },
      };
    }
    if (input.op === "fileInfo") {
      reads.push(input);
      return { type: "fileInfo", file: { size: body.length, version: "a".repeat(64) } };
    }
    if (input.op === "fileRange") {
      reads.push(input);
      return { type: "fileRange", base64: btoa(body) };
    }
    return { type: "closed" };
  });
  useWagent.setState({
    connection: "conn",
    selected: session.id,
    catalog: projectCatalog("conn", catalog),
  });
  await using screen = await renderPage();
  await userEvent.click(screen.getByRole("button", { name: "Toggle thread details panel" }));
  expect(reads).toEqual([]);
  await userEvent.click(screen.getByRole("button", { name: "Open file reader" }));
  const reader = screen.getByRole("complementary", { name: "File reader" });
  await userEvent.click(reader.getByRole("button", { name: "Report.md" }));
  await expect.element(reader.getByRole("heading", { name: "Remote report" })).toBeVisible();
  expect(reads).toMatchObject([
    { op: "listFiles", path: "/repo", connection: "conn", sessionId: "files" },
    { op: "fileInfo", path: "/repo/Report.md" },
    { op: "fileRange", path: "/repo/Report.md", offset: 0, length: body.length },
  ]);
  await userEvent.click(reader.getByRole("button", { name: "Close", exact: true }));
  await expect.element(reader).not.toBeInTheDocument();
  const modifier = navigator.platform.includes("Mac") ? "Meta" : "Control";
  await userEvent.keyboard(`{${modifier}>}o{/${modifier}}`);
  await expect.element(reader.getByRole("button", { name: "Report.md" })).toBeVisible();
});

it("keeps UTF-8 characters intact across overlapping reader pages", () => {
  const input = "a".repeat(PAGE_BYTES - 1) + "🌱";
  const bytes = new TextEncoder().encode(input);
  const pages = [0, 1].map((page) => {
    const { from, length } = textPageRange(bytes.length, page);
    return decodeTextPage(bytes.slice(from, from + length), bytes.length, page).text;
  });
  expect(pages[1]).toBe("🌱");
  expect(pages.join("")).toBe(input);
});

it("does not browse the remote filesystem root when the project path is missing", async () => {
  const reads: WagentRequest[] = [];
  using _bridge = desktop(async (input) => {
    reads.push(input);
    return { type: "closed" };
  });
  await using screen = await render(
    <WagentFiles connection="conn" sessionId="files" root="" close={() => {}} />,
  );
  await expect.element(screen.getByText("Unable to open this directory.")).toBeVisible();
  expect(reads).toEqual([]);
});

it("confirms archive state from the same remote session even when the write reply is lost", async () => {
  const session = { id: "A", wagentNativeSessionId: "native", title: "Chat", archived: false };
  const catalog = { projects: [{ id: "p", name: "Example", path: "/repo", sessions: [session] }] };
  let writes = 0;
  let failRead = false;
  using _bridge = desktop(async (input) => {
    if (input.op === "catalog" && !failRead) return { type: "catalog", catalog };
    if (input.op === "archive") {
      writes++;
      session.archived = input.archived;
      if (failRead) return { type: "archiveUpdated" };
    }
    return { type: "error", code: "unavailable" };
  });
  const initial = projectCatalog("c", catalog);
  const { thread } = initial.rows[0]!;
  const ref = { environmentId: initial.environmentId, threadId: thread.id };
  useWagent.setState({ connection: "c", selected: session.id, catalog: initial });
  organizeWagent(ref, { type: "settle" });
  setDraft(session.id, { text: "draft" });
  expect(await setWagentArchived(ref, true, "old")).toBe(false);
  expect(writes).toBe(0);
  expect(await setWagentArchived(ref, true, "native")).toBe(true);
  expect(useWagent.getState().selected).toBeNull();
  expect(useWagent.getState().catalog?.rows).toHaveLength(0);
  expect(useWagent.getState().catalog?.archived).toHaveLength(1);
  expect(await setWagentArchived(ref, false, "native")).toBe(true);
  expect(useWagent.getState().marks.get(session.id)?.settledAt).toBeNull();
  expect(useWagent.getState().drafts.get(session.id)?.text).toBe("draft");
  expect(writes).toBe(2);
  failRead = true;
  expect(await setWagentArchived(ref, true, "native")).toBe(false);
  expect(writes).toBe(3);
});

it("recovers interrupted image drafts after expiry for the same account only", async () => {
  using _bridge = desktop(async () => ({ type: "error", code: "expired" }));
  const login = {
    type: "connected",
    connection: "before",
    origin: "https://one.test",
    catalog: { projects: [] },
  } as const;
  const images = [{ name: "snap.png", mimeType: "image/png", dataBase64: "c25hcA==" }] as const;
  await connectWagent(login, "reader");
  setDraft("remote", { text: "", images, status: "sending" });
  await refreshCatalog("before");
  expect(useWagent.getState().connection).toBeNull();
  await connectWagent({ ...login, connection: "after" }, "reader");
  expect(useWagent.getState().drafts.get("remote")).toMatchObject({
    text: "",
    images,
    status: "uncertain",
  });
  await refreshCatalog("after");
  await connectWagent({ ...login, connection: "other" }, "other-reader");
  expect(useWagent.getState().drafts.size).toBe(0);
});
