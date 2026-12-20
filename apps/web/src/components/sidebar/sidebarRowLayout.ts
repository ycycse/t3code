import type { SidebarRowLayout, SidebarRowToken } from "@t3tools/client-runtime/thread-row-layout";

export * from "@t3tools/client-runtime/thread-row-layout";

const SHARED_TEXT_CLASS_NAME = "min-w-0 max-w-max basis-0 grow-[100]";

/**
 * Text items split a crowded line evenly and give back what they don't need, so a short branch
 * keeps its full width beside a long project name. Spacers get only what the text leaves over.
 */
export function sidebarRowItemFlexClassName(token: SidebarRowToken, titleStretches: boolean) {
  switch (token.id) {
    case "spacer":
      return "min-w-0 flex-1";
    case "title":
      // A crowded line still leaves the title a few characters.
      return titleStretches
        ? "min-w-12 basis-0 grow-[100]"
        : "min-w-12 max-w-max basis-0 grow-[100]";
    case "projectName":
      return SHARED_TEXT_CLASS_NAME;
    case "branch":
    case "environment":
      return token.form === "compact" ? "shrink-0" : SHARED_TEXT_CLASS_NAME;
    default:
      return "shrink-0";
  }
}

/** A lone right-aligned provider belongs beside the directory in a project list.
 * Keep separate lines for real activity, branch names and manually positioned items. */
export function projectRowLines(
  layout: SidebarRowLayout,
  hasContent: (token: SidebarRowToken) => boolean,
) {
  if (
    !layout.top.some((token) => token.id === "title") ||
    !layout.middle.some((token) => token.id === "projectName" && hasContent(token))
  )
    return layout;

  const footer = layout.bottom.filter(hasContent);
  const [spacer, agents] = footer;
  if (footer.length !== 2 || spacer?.id !== "spacer" || agents?.id !== "agents") return layout;

  const middle = [...layout.middle];
  // Keep a custom spacer where it was. Otherwise align the time with the provider.
  if (!middle.some((token) => token.id === "spacer")) {
    middle.splice(middle.at(-1)?.id === "time" ? middle.length - 1 : middle.length, 0, spacer);
  }
  middle.push(agents);
  return { top: layout.top, middle, bottom: [] };
}
