import { useAtomValue } from "@effect/atom-react";
import type { WagentDetail } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { SquareMenuIcon, XIcon, BookOpenIcon, EllipsisIcon, FolderIcon } from "lucide-react";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { shortcutLabelForCommand } from "../../keybindings";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { ThreadDetailsSurface } from "../chat/ThreadDetailsCard";
import { ThreadDetailsBlocks } from "../chat/ThreadDetailsBlocks";
import { ThreadDetailsControl } from "../chat/ThreadDetailsControl";
import { ThreadDetailsItemsMenuItems } from "../chat/ThreadDetailsItemsMenu";
import { Menu, MenuPopup, MenuTrigger } from "../ui/menu";
import {
  resolveThreadDetailsOrder,
  resolveThreadDetailsVisibility,
} from "../chat/threadDetailsItems";
import { UsageRow } from "../chat/ThreadDetailsUsage";
import { ThreadDetailsSection } from "../chat/ThreadDetailsSection";
import { Button } from "../ui/button";
import { Toggle } from "../ui/toggle";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { wagentModelSummary, wagentQuota, type WagentRow } from "./adapter";
import { toggleWagentDetails, openWagentFiles, useWagent } from "./store";

export function WagentDetailsButton() {
  const gt = useGT();
  const open = useWagent((state) => state.detailsOpen);
  const shortcut = shortcutLabelForCommand(
    useAtomValue(primaryServerKeybindingsAtom),
    "threadPanel.toggle",
  );
  return (
    <SharedTooltipTrigger
      label={shortcut ? gt`Toggle thread details (${{ shortcut }})` : gt`Toggle thread details`}
      render={
        <Toggle
          variant="ghost"
          size="sm"
          aria-label={gt`Toggle thread details panel`}
          pressed={open}
          onPressedChange={toggleWagentDetails}
        >
          <SquareMenuIcon className="size-4" />
        </Toggle>
      }
    />
  );
}

export function WagentThreadDetails({
  row,
  detail,
  stale,
}: {
  row: WagentRow;
  detail: WagentDetail;
  stale: boolean;
}) {
  const gt = useGT();
  const order = useClientSettings(resolveThreadDetailsOrder);
  const visible = useClientSettings(resolveThreadDetailsVisibility);
  const now = useNowMinute();
  const { provider, model, effort, current } = wagentModelSummary(detail, row);
  const interaction = detail.interaction;
  const runtime = detail.wagentRuntime ?? row.thread.wagentRuntime;
  const account =
    (detail.wagentShared?.available && detail.wagentShared.accountName) ||
    (runtime?.accountSource === "running" ? runtime.accountName : null);
  const remaining = detail.wagentContextRemaining;
  const quotas = stale ? [] : wagentQuota(detail, row, Date.parse(now + ":00Z") / 1000);
  const periods = { "5h": gt`5-hour`, week: gt`Weekly`, day: gt`Daily`, month: gt`Monthly` };
  const facts = [
    [gt`Agent`, provider.displayName],
    [gt`Account`, account],
    [gt`Model`, model],
    [gt`Reasoning effort`, effort],
    [gt`Mode`, current?.mode],
    [gt`Status`, interaction?.state],
    [gt`Queued`, interaction?.queue?.length || null],
  ] as const;
  return (
    <aside
      aria-label={gt`Thread details`}
      className="z-10 mt-2 mr-3 mb-3 w-72 max-w-[95%] shrink-0 h-[calc(100%-1.25rem)] @max-3xl:absolute @max-3xl:inset-y-0 @max-3xl:right-0"
    >
      <ThreadDetailsSurface>
        <ThreadDetailsBlocks
          order={order}
          density="full"
          blocks={{
            environment: visible.environment ? (
              <div
                className="flex min-w-0 items-center gap-2 px-2.5 py-1.5"
                aria-label={row.project.workspaceRoot}
              >
                <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{row.project.title}</div>
                  <div className="truncate text-xs text-muted-foreground" dir="rtl">
                    <bdi>{row.project.workspaceRoot}</bdi>
                  </div>
                </div>
              </div>
            ) : null,
            openIn: visible.openIn ? (
              <ThreadDetailsControl onClick={openWagentFiles}>
                <BookOpenIcon className="size-4 text-muted-foreground" />
                <T>Open file reader</T>
              </ThreadDetailsControl>
            ) : null,
            usage: visible.usage ? (
              <ThreadDetailsSection headingId="wagent-limits" title={gt`Usage limits`}>
                {quotas.length === 0 ? (
                  <p className="px-2.5 text-xs text-muted-foreground">
                    <T>No current quota reported for this account.</T>
                  </p>
                ) : (
                  <div className="grid grid-cols-[auto_minmax(2rem,1fr)_auto] gap-x-2 text-xs">
                    {quotas.map(({ group, period, left, reset, registered }) => {
                      const label = [group, periods[period]].filter(Boolean).join(" · ");
                      const value = `${Math.round(left)}%`;
                      return (
                        <UsageRow
                          key={label}
                          label={label}
                          value={value}
                          fill={left}
                          tone={left <= 10 ? "warning" : null}
                          tooltip={
                            <div>
                              {gt`${{ label }}: ${{ left }}% left`}
                              {registered && (
                                <p>
                                  <T>Registered account</T>
                                </p>
                              )}
                              {reset && (
                                <p>{gt`Resets ${{ time: new Date(reset * 1000).toLocaleString() }}`}</p>
                              )}
                            </div>
                          }
                        />
                      );
                    })}
                  </div>
                )}
              </ThreadDetailsSection>
            ) : null,
            context:
              visible.context && remaining !== undefined && remaining >= 0 && remaining <= 100 ? (
                <ThreadDetailsSection headingId="wagent-context" title={gt`Context window`}>
                  <div className="grid grid-cols-[auto_minmax(2rem,1fr)_auto] gap-x-2 text-xs">
                    <UsageRow
                      label={gt`Context remaining`}
                      fill={remaining}
                      tone={null}
                      value={`${Math.round(remaining)}%`}
                      tooltip={gt`Context remaining`}
                    />
                  </div>
                </ThreadDetailsSection>
              ) : null,
          }}
        />
        <ThreadDetailsSection
          headingId="wagent-details"
          title={gt`WAgent`}
          actions={
            <>
              <Menu>
                <MenuTrigger
                  render={
                    <Button variant="ghost-muted" size="icon-xs" aria-label={gt`Thread details`} />
                  }
                >
                  <EllipsisIcon />
                </MenuTrigger>
                <MenuPopup align="end">
                  <ThreadDetailsItemsMenuItems
                    items={["environment", "openIn", "usage", "context"]}
                  />
                </MenuPopup>
              </Menu>
              <Button
                variant="ghost-muted"
                size="icon-xs"
                aria-label={gt`Close`}
                onClick={toggleWagentDetails}
              >
                <XIcon />
              </Button>
            </>
          }
        >
          {stale && (
            <p className="mb-2 px-2.5 text-xs text-warning">
              <T>Showing the last available session details.</T>
            </p>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 px-2.5 py-1 text-xs">
            {facts.map(([label, value]) =>
              value ? (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-right break-all">{value}</dd>
                </div>
              ) : null,
            )}
          </dl>
        </ThreadDetailsSection>
      </ThreadDetailsSurface>
    </aside>
  );
}
