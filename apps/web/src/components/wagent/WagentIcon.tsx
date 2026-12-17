import { useGT } from "gt-react";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useWagent } from "./store";
import symbol from "./will-symbol-c.png";

export function WagentIcon({ className = "size-4" }: { className?: string }) {
  return (
    <img src={symbol} alt="" draggable={false} className={className + " shrink-0 object-contain"} />
  );
}

// A shared session uses its service mark in the project's icon slot.
export function WagentSourceIcon() {
  const gt = useGT();
  const host = useWagent((state) => state.catalog?.label);
  const name = gt`WAgent`;
  const label = host && host !== name ? name + " · " + host : name;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <span
          role="img"
          aria-label={label}
          className="inline-flex size-4 shrink-0 items-center justify-center"
        />
      }
    >
      <WagentIcon className="size-3.5" />
    </SharedTooltipTrigger>
  );
}
