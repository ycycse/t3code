import {
  wagentApprovalChoices,
  wagentCanReview,
  wagentIsCodex,
  type WagentApproval,
  type WagentApprovalChoice,
  type WagentChange,
  type WagentDetail,
} from "@t3tools/contracts";
import { useState } from "react";
import { T, useGT } from "gt-react";
import { PanelsTopLeft, ShieldQuestion } from "lucide-react";
import { Button } from "../ui/button";
import { WagentQuestions } from "./WagentQuestions";

function ApprovalDetails({ item }: { item: WagentApproval }) {
  const review = item.kind === "fileChangeApproval" ? item.review : undefined;
  const cwd = "cwd" in item ? item.cwd : review?.cwd;
  const content =
    item.kind === "commandApproval"
      ? item.command
      : item.kind === "permissionApproval"
        ? JSON.stringify(item.permissions, null, 2)
        : review?.text;
  return (
    <>
      <div className="font-medium">{item.title}</div>
      {item.description && (
        <p className="whitespace-pre-wrap text-muted-foreground">{item.description}</p>
      )}
      {content && (
        <pre
          dir="ltr"
          className="max-h-48 overflow-auto rounded-lg bg-muted/60 p-2 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]"
        >
          {content}
        </pre>
      )}
      {cwd && (
        <div className="font-mono text-xs text-muted-foreground">
          <T>Working directory</T> · {cwd}
        </div>
      )}
      {item.kind === "fileChangeApproval" && item.grantRoot && (
        <div className="font-mono text-xs">
          <T>Access scope</T> · {item.grantRoot}
        </div>
      )}
      {item.kind === "permissionApproval" && item.environmentId && (
        <div className="font-mono text-xs">
          <T>Environment</T> · {item.environmentId}
        </div>
      )}
    </>
  );
}

export type Respond = (change: Extract<WagentChange, { kind: "respond" }>) => Promise<boolean>;

function ApprovalButtons({
  item,
  choices,
  disabled,
  onRespond,
}: {
  item: WagentApproval;
  choices: WagentApprovalChoice[];
  disabled: boolean;
  onRespond: Respond;
}) {
  // Keep this request locked across SSE refreshes until the pending card disappears.
  const [submitted, setSubmitted] = useState(false);
  const gt = useGT();
  const labels: Record<string, string> = {
    accept: gt`Allow`,
    decline: gt`Decline`,
    cancel: gt`Decline and stop turn`,
    turn: gt`Allow for this turn`,
    session: gt`Allow for this session`,
  };
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {choices.map((choice) => (
        <Button
          key={choice.id}
          size="sm"
          variant={choice.id === "accept" && !choice.label ? "default" : "outline"}
          className="h-auto max-w-full whitespace-normal"
          disabled={disabled || submitted}
          onClick={async () => {
            if (await onRespond({ kind: "respond", approval: item, choice: choice.id }))
              setSubmitted(true);
          }}
        >
          {choice.label ?? labels[choice.id]}
        </Button>
      ))}
    </div>
  );
}

export function WagentApprovals({
  detail,
  disabled,
  onRespond,
  onWeb,
}: {
  detail: WagentDetail;
  disabled: boolean;
  onRespond: Respond;
  onWeb: () => void;
}) {
  const gt = useGT();
  const items = detail.interaction?.pending ?? [];
  const codex = wagentIsCodex(detail);
  const cards = items.flatMap((item) => {
    if (!("kind" in item) || !wagentCanReview(detail, item)) return [];
    const choices = item.kind === "userInput" ? [] : wagentApprovalChoices(item, codex);
    return item.kind === "userInput" || choices.length ? [{ item, choices }] : [];
  });
  const web = cards.length < items.length || Boolean(detail.interaction?.pendingInputs?.length);
  return (
    <div className="max-h-[42dvh] space-y-2 overflow-y-auto overscroll-contain p-0.5">
      {cards.map(({ item, choices }) => {
        const key = JSON.stringify([detail.wagentShared?.generation, item.id, item.createdAt]);
        if (item.kind === "userInput")
          return (
            <WagentQuestions
              key={JSON.stringify([detail.wagentShared?.generation, item])}
              item={item}
              detail={detail}
              disabled={disabled}
              onRespond={onRespond}
            />
          );

        return (
          <section
            key={key}
            className="space-y-2 rounded-xl border border-warning/40 bg-card p-3 text-sm select-text [overflow-wrap:anywhere]"
          >
            <div className="flex items-center gap-1.5 text-xs font-medium text-warning-foreground">
              <ShieldQuestion className="size-4" />
              <T>Approval required</T>
              {item.threadId !== detail.wagentNativeSessionId && <span>· {item.threadId}</span>}
            </div>
            <ApprovalDetails item={item} />
            {item.kind !== "mcpElicitation" &&
              !choices.some((c) => "decision" in c.response && c.response.decision === "accept") &&
              (item.kind === "permissionApproval" || item.decisions.includes("accept")) && (
                <p className="text-xs text-muted-foreground">
                  <T>Review the full request in the original client before allowing it.</T>
                </p>
              )}
            <ApprovalButtons
              item={item}
              choices={choices}
              disabled={disabled}
              onRespond={onRespond}
            />
          </section>
        );
      })}
      {web && (
        <Button variant="outline" size="sm" onClick={onWeb}>
          <PanelsTopLeft />
          {gt`Review in WAgent Web`}
        </Button>
      )}
    </div>
  );
}
