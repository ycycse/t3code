import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { ProjectFavicon, type ProjectFaviconProject } from "./ProjectFavicon";

export const LOCAL_DEVICE_ICON = (
  <EnvironmentMachineIcon aria-hidden kind="laptop" className="size-4 shrink-0 text-icon-muted" />
);

/** Move the two marks as one item when a sidebar layout reorders its columns. */
export function ProjectIcons({
  sourceIcon,
  project,
  fallbackProjects,
  className,
}: {
  sourceIcon?: ReactNode;
  project: ProjectFaviconProject | null;
  fallbackProjects?: readonly ProjectFaviconProject[];
  className?: string;
}) {
  if (!sourceIcon && !project) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1", className)}>
      {sourceIcon}
      {project && (
        <ProjectFavicon
          project={project}
          fallbackProjects={fallbackProjects ?? []}
          className="size-4"
        />
      )}
    </span>
  );
}
