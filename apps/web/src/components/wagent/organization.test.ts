import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { afterEach, expect, it } from "vite-plus/test";
import { connectWagent, organizeWagent, readWagentThread, useWagent } from "./store";

afterEach(() => useWagent.setState(useWagent.getInitialState(), true));

function ref(connection: string, id = "s1") {
  return scopeThreadRef(EnvironmentId.make("wagent-" + connection), ThreadId.make(id));
}

function login(connection: string, username = "first", origin = "https://one.test", activity = {}) {
  return connectWagent(
    {
      type: "connected",
      connection,
      origin,
      catalog: {
        projects: [
          {
            id: "repo",
            path: "/repo",
            name: "Repo",
            sessions: [
              { id: "s1", title: "First", archived: false, updatedAt: 1700000020, ...activity },
              { id: "s2", title: "Second", archived: false, updatedAt: 1700000010 },
            ],
          },
        ],
      },
    },
    username,
  );
}

it("remembers marks across logins only for the same service and account and ignores stale menu actions", async () => {
  await login("a");
  organizeWagent(ref("a", "s1"), { type: "settle" });
  await login("b", "other");
  expect(useWagent.getState().selected).toBe("s1");
  await login("c", "first", "https://two.test");
  expect(useWagent.getState().selected).toBe("s1");
  await login("d");
  expect(useWagent.getState().selected).toBe("s2");
  organizeWagent(ref("a", "s1"), { type: "unsettle" });
  expect(readWagentThread(ref("d"))?.settledAt).toBeTruthy();
  organizeWagent(ref("d", "s1"), { type: "unsettle" });
  await login("e");
  expect(useWagent.getState().selected).toBe("s1");
});

it.each([
  { updatedAt: 1700000021 },
  { wagentUnread: true },
  { wagentAttention: true },
  { wagentWorking: true },
])("removes a saved mark on new remote activity %j", async (activity) => {
  const account = Object.keys(activity)[0]!;
  await login("a", account);
  organizeWagent(ref("a", "s1"), { type: "settle" });
  organizeWagent(ref("a", "s2"), { type: "settle" });
  await login("b", account);
  expect(useWagent.getState().selected).toBeNull();
  await login("c", account, "https://one.test", activity);
  expect(useWagent.getState().selected).toBe("s1");
  await login("d", account);
  expect(readWagentThread(ref("d"))?.settledAt).toBeNull();
  expect(readWagentThread(ref("d", "s2"))?.settledAt).toBeTruthy();
});

it("persists local pin order and aliases across reconnects, independently of snooze, read and settle", async () => {
  await login("old", "pin");
  const target = ref("old");
  organizeWagent(target, { type: "rename", title: "Alias" });
  organizeWagent(target, { type: "settle" });
  organizeWagent(target, { type: "pin", orderKey: "a" });
  organizeWagent(target, { type: "unread" });
  organizeWagent(target, { type: "snooze", until: "2099-05-01T00:00:00.000Z" });
  await login("new", "pin");
  const fresh = ref("new");
  expect(readWagentThread(fresh)).toMatchObject({
    title: "Alias",
    settledAt: null,
    pinOrderKey: "a",
    unread: true,
    snoozedUntil: "2099-05-01T00:00:00.000Z",
  });
  organizeWagent(fresh, { type: "wake" });
  organizeWagent(fresh, { type: "read" });
  organizeWagent(fresh, { type: "pin", orderKey: "b" });
  organizeWagent(target, { type: "unpin" });
  await login("again", "pin", "https://one.test", { updatedAt: 1700000200 });
  expect(readWagentThread(ref("again"))).toMatchObject({
    pinOrderKey: "b",
    snoozedUntil: null,
    unread: false,
    title: "Alias",
  });
  organizeWagent(ref("again"), { type: "settle" });
  expect(readWagentThread(ref("again"))).toMatchObject({
    pinOrderKey: null,
    pinnedAt: null,
    settledOverride: "settled",
  });
  await login("other", "another");
  expect(readWagentThread(ref("other"))).toMatchObject({
    title: "First",
    pinnedAt: null,
    settledAt: null,
  });
});

it("keeps the remote unread snapshot separate from the local read marker", async () => {
  await login("a", "reader", "https://one.test", { wagentUnread: true });
  organizeWagent(ref("a"), { type: "read" });
  organizeWagent(ref("a"), { type: "settle" });
  await login("b", "reader", "https://one.test", { wagentUnread: true });
  expect(readWagentThread(ref("b"))).toMatchObject({ unread: false, settledOverride: "settled" });
});
