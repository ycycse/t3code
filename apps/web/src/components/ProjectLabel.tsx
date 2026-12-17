import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { ProjectFavicon, type ProjectFaviconProject } from "./ProjectFavicon";

export const LOCAL_DEVICE_ICON = (
  <EnvironmentMachineIcon aria-hidden kind="laptop" className="size-3.5 shrink-0 text-icon-muted" />
);

/** Put the source after the project name, or in the icon slot for an unassigned session. */
export function ProjectLabel({
  children,
  sourceIcon,
  project,
  fallbackProjects,
  className,
}: {
  children?: ReactNode;
  sourceIcon?: ReactNode;
  project: ProjectFaviconProject | null;
  fallbackProjects?: readonly ProjectFaviconProject[];
  className?: string;
}) {
  if (!sourceIcon && !project && !children) return null;
  return (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-1.5",
        !children && "shrink-0 gap-1",
        className,
      )}
    >
      {project ? (
        <ProjectFavicon
          project={project}
          fallbackProjects={fallbackProjects ?? []}
          className="size-4"
        />
      ) : (
        sourceIcon
      )}
      {children}
      {project && sourceIcon}
    </span>
  );
}
