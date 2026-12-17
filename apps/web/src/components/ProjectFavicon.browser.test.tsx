import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts";
import { Atom, AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../test/render";
import { ProjectFavicon, type ProjectFaviconProject } from "./ProjectFavicon";
import "../index.css";

const state = vi.hoisted(() => ({
  favicon: undefined as Atom.Atom<string | null> | undefined,
  faviconByCwd: new Map<string, Atom.Atom<string | null>>(),
  refresh: (() => {}) as () => void,
}));
vi.mock(import("../state/clientHostEnvironment"), () => ({
  useIsClientHostEnvironment: (id) => id === "this-device",
}));
vi.mock(import("../state/assets"), () => ({
  projectFaviconUrlAtom: (target: { readonly cwd: string }) => {
    const byCwd = state.faviconByCwd.get(target.cwd);
    if (byCwd) return byCwd;
    if (!state.favicon) throw new Error("Favicon resource not configured");
    return state.favicon;
  },
  refreshProjectFaviconUrl: () => state.refresh(),
}));

it("asks for a new URL when a remote icon's URL stops loading", async () => {
  const registry = AtomRegistry.make();
  const favicon = Atom.make<string | null>("http://127.0.0.1:9/api/assets/expired/favicon.svg");
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>';
  const freshUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  state.favicon = favicon;
  state.refresh = () => registry.set(favicon, freshUrl);
  const project: ProjectFaviconProject = {
    environmentId: EnvironmentId.make("test"),
    workspaceRoot: "/project",
    title: "Project",
    faviconPath: null,
    projectIcon: null,
  };
  try {
    await using screen = await render(
      <RegistryContext value={registry}>
        <ProjectFavicon project={project} />
      </RegistryContext>,
    );
    await expect
      .poll(() => screen.container.querySelector("img:not(.hidden)")?.getAttribute("src"))
      .toBe(freshUrl);
  } finally {
    URL.revokeObjectURL(freshUrl);
    registry.dispose();
  }
});

it("uses a laptop only for a local project without an icon, including the deferred preview", async () => {
  const local = {
    environmentId: EnvironmentId.make("this-device"),
    workspaceRoot: "/local",
    title: "Repo",
  };
  const remote = { ...local, environmentId: EnvironmentId.make("ssh"), workspaceRoot: "/remote" };
  state.favicon = Atom.make<string | null>(null);
  await using screen = await render(
    <div>
      <div data-testid="local">
        <ProjectFavicon project={local} />
      </div>
      <div data-testid="deferred">
        <ProjectFavicon project={local} defer />
      </div>
      <div data-testid="group">
        <ProjectFavicon project={local} fallbackProjects={[remote]} />
      </div>
      <div data-testid="ssh">
        <ProjectFavicon project={remote} />
      </div>
      <div data-testid="custom">
        <ProjectFavicon
          project={{ ...local, projectIcon: { kind: "monogram", text: "X", color: "blue" } }}
        />
      </div>
    </div>,
  );
  for (const name of ["local", "deferred", "group"]) {
    const root = screen.getByTestId(name).element();
    await expect.element(root.querySelector<SVGElement>(".lucide-laptop")).toBeVisible();
    expect(root.querySelector('[data-slot="project-monogram"]')).toBeNull();
  }
  await expect.element(screen.getByTestId("ssh")).toHaveTextContent("RO");
  await expect.element(screen.getByTestId("custom")).toHaveTextContent("X");
});

it("keeps a discovered project favicon in preference to the laptop", async () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="6"/></svg>';
  const url = "data:image/svg+xml," + encodeURIComponent(svg);
  state.favicon = Atom.make<string | null>(url);
  await using screen = await render(
    <ProjectFavicon
      project={{
        environmentId: EnvironmentId.make("this-device"),
        workspaceRoot: "/local",
        title: "Repo",
      }}
    />,
  );
  await expect.poll(() => screen.container.querySelector("img")?.naturalWidth).toBe(16);
  expect(screen.container.querySelector(".lucide-laptop")).toBeNull();
});
