import { WagentRequest, WagentResponse } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { DesktopClientSettings } from "../../settings/DesktopClientSettings.ts";
import { createWagentClient } from "../../wagent/client.ts";
import * as Electron from "electron";
import { msg } from "gt-i18n";
import { m } from "../../i18n/messages.ts";
import { createWagentSessionStore } from "../../wagent/session.ts";
import { openWagentWeb } from "../../wagent/workbench.ts";
import { WAGENT_CHANNEL } from "../channels.ts";
import { makeIpcMethod } from "../DesktopIpc.ts";

const sessions = createWagentSessionStore(
  () => Electron.app.getPath("userData"),
  Electron.safeStorage,
  () =>
    Electron.dialog.showErrorBox(
      "WAgent",
      m(
        msg(
          "Could not remove the saved WAgent session. Check the app data folder permissions before restarting.",
        ),
      ),
    ),
);
const client = createWagentClient(openWagentWeb, sessions);
export const setWagentEnabled = client.setEnabled;

export const initializeWagent = Effect.gen(function* () {
  const settings = yield* DesktopClientSettings;
  const enabled = yield* settings.get.pipe(
    Effect.map((saved) => Option.isNone(saved) || saved.value.wagentEnabled),
    Effect.orElseSucceed(() => undefined),
  );
  setWagentEnabled(enabled);
});

export const wagent = makeIpcMethod({
  channel: WAGENT_CHANNEL,
  payload: WagentRequest,
  result: WagentResponse,
  handler: Effect.fn("desktop.ipc.wagent")(function* (input) {
    return yield* Effect.promise(() => client(input));
  }),
});
