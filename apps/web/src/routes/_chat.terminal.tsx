import { createFileRoute } from "@tanstack/react-router";
import { TerminalWorkspace } from "../components/terminal/TerminalWorkspace";

export const Route = createFileRoute("/_chat/terminal")({ component: TerminalWorkspace });
