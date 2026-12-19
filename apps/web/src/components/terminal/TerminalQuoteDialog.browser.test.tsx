import "../../index.css";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { useComposerDraftStore } from "../../composerDraftStore";
import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { environmentThreadShells } from "../../state/threads";
import { makeThreadFixture } from "../../test-fixtures";
import { SidebarProvider } from "../ui/sidebar";
import { projectCatalog } from "../wagent/adapter";
import { setDraft, useWagent } from "../wagent/store";
import { __setClientSettingsForTests, getClientSettings } from "../../hooks/useSettings";
import { TerminalQuoteDialog } from "./TerminalQuoteDialog";

it.each([
  { target: "Local", enabled: true },
  { target: "Shared", enabled: true },
  { target: "Local", enabled: true, note: true },
  { target: "Shared", enabled: true, note: true },
  { target: "Local", enabled: false },
  { target: "Shared", enabled: true, note: true, linkOnly: true },
  { target: "Local", enabled: true, note: true, linkOnly: true },
])(
  "quotes into $target with colliding thread IDs and shared sessions enabled=$enabled note=$note",
  async ({ target, enabled, note, linkOnly }) => {
    using stack = new DisposableStack();
    const settings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(settings));
    __setClientSettingsForTests({ ...settings, wagentEnabled: enabled });
    const local = makeThreadFixture({
      environmentId: EnvironmentId.make("local"),
      id: ThreadId.make("same"),
      title: "Local",
    });
    const ref = scopeThreadRef(local.environmentId, local.id);
    const registry = AtomRegistry.make({
      initialValues: [
        [environmentThreadShells.visibleThreadShellsAtom, [local], { skipInitialRun: true }],
      ],
    });
    stack.defer(() => registry.dispose());
    const previous = useComposerDraftStore.getState();
    stack.defer(() => useComposerDraftStore.setState(previous, true));
    stack.defer(() => useWagent.setState(useWagent.getInitialState(), true));
    useWagent.setState({
      connection: "test",
      catalog: projectCatalog("test", {
        projects: [
          {
            id: "p",
            name: "Project",
            path: "/remote",
            sessions: [{ id: "same", title: "Shared", archived: false }],
          },
        ],
      }),
    });
    previous.setPrompt(ref, "local draft");
    setDraft("same", { text: "remote draft" });
    const selection = {
      terminalId: "term",
      terminalLabel: "tmux · shell",
      lineStart: 2,
      lineEnd: 3,
      text: "alpha\n```\nbeta",
    };
    const links: string[] = [];
    await using _screen = await render(
      <RegistryContext value={registry}>
        <SidebarProvider>
          {note ? (
            <TerminalQuoteDialog
              note={{
                linkOnly: !!linkOnly,
                text: "my note",
                linked: ({ ref }) => links.push(ref.environmentId),
              }}
              onClose={() => {}}
            />
          ) : (
            <TerminalQuoteDialog selection={selection} onClose={() => {}} />
          )}
        </SidebarProvider>
      </RegistryContext>,
      { router: "/terminal" },
    );
    const dialog = page.getByRole("dialog");
    if (!enabled) {
      await expect.element(dialog.getByText("Shared", { exact: true })).not.toBeInTheDocument();
      expect(dialog.element().textContent).not.toContain("WAgent");
    }
    await userEvent.click(dialog.getByText(target, { exact: true }));
    const native = previous.getComposerDraft(ref);
    const remote = useWagent.getState().drafts.get("same");
    expect(native?.prompt).toContain("local draft");
    expect(remote?.text).toContain("remote draft");
    if (note) {
      expect(links).toEqual([target === "Local" ? "local" : "wagent-test"]);
      if (linkOnly) {
        expect(native?.prompt).toBe("local draft");
        expect(remote?.text).toBe("remote draft");
        return;
      }
      expect(native?.prompt).toBe(target === "Local" ? "local draft\n\nmy note" : "local draft");
      expect(remote?.text).toBe(target === "Shared" ? "remote draft\n\nmy note" : "remote draft");
      return;
    }
    if (target === "Local") {
      expect(native?.terminalContexts).toMatchObject([{ ...selection, threadId: ref.threadId }]);
      expect(native?.prompt).toContain("t3-context://");
      expect(remote?.text).toBe("remote draft");
    } else {
      expect(native?.terminalContexts).toEqual([]);
      expect(native?.prompt).toBe("local draft");
      expect(remote?.text).toContain("````text\n" + selection.text + "\n````");
    }
  },
);
