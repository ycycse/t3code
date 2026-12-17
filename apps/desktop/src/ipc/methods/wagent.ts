import { WagentRequest, WagentResponse } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { createWagentClient } from "../../wagent/client.ts";
import { openWagentWeb } from "../../wagent/workbench.ts";
import { WAGENT_CHANNEL } from "../channels.ts";
import { makeIpcMethod } from "../DesktopIpc.ts";

const client = createWagentClient(openWagentWeb);

export const wagent = makeIpcMethod({
  channel: WAGENT_CHANNEL,
  payload: WagentRequest,
  result: WagentResponse,
  handler: Effect.fn("desktop.ipc.wagent")(function* (input) {
    return yield* Effect.promise(() => client(input));
  }),
});
