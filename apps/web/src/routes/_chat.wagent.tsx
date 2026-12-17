import { createFileRoute } from "@tanstack/react-router";
import { WagentPage } from "../components/wagent/WagentPage";

export const Route = createFileRoute("/_chat/wagent")({ component: WagentPage });
