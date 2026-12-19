import { NoteFileRequest, NoteFileResult } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { DesktopEnvironment } from "../../app/DesktopEnvironment.ts";
import { ElectronShell } from "../../electron/ElectronShell.ts";
import { createNoteFiles } from "../../notes/files.ts";
import { NOTE_FILE_CHANNEL } from "../channels.ts";
import { makeIpcMethod } from "../DesktopIpc.ts";

let files: ReturnType<typeof createNoteFiles> | undefined;
export const noteFile = makeIpcMethod({
  channel: NOTE_FILE_CHANNEL,
  payload: NoteFileRequest,
  result: NoteFileResult,
  handler: Effect.fn("desktop.ipc.noteFile")(function* (input) {
    const environment = yield* DesktopEnvironment;
    const shell = yield* ElectronShell;
    const handle = (files ??= createNoteFiles(environment.stateDir));
    let selected: string | undefined;
    const result = yield* Effect.promise(() =>
      handle(input, (path) => {
        selected = path;
      }),
    );
    if (selected) yield* shell.showItemInFolder(selected);
    return result;
  }),
});
