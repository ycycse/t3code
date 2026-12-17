import {
  wagentActions,
  wagentLiveSettings,
  type WagentChange,
  type WagentDetail,
  type WagentRuntimeOptions,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Spinner } from "../ui/spinner";
import { call, type Problem } from "./store";
import { ProblemNotice } from "./ProblemNotice";
import { WagentPermissions, type PermissionEdits } from "./WagentPermissions";
import { WagentPicker } from "./WagentPicker";

export function WagentSettingsDialog({
  permissions,
  connection,
  detail,
  busy,
  onSave,
  onClose,
  onWeb,
}: {
  permissions: boolean;
  connection: string;
  detail: WagentDetail;
  busy: boolean;
  onSave: (change: WagentChange) => void;
  onClose: () => void;
  onWeb: () => void;
}) {
  const gt = useGT();
  const actions = wagentActions(detail);
  const [options, setOptions] = useState<WagentRuntimeOptions>();
  const [error, setError] = useState<Problem>();
  const [model, setModel] = useState<string>();
  const [effort, setEffort] = useState<string>();
  const [tier, setTier] = useState<string | null>();
  const [edits, setEdits] = useState<PermissionEdits>({});
  const [mode, setMode] = useState<string>();
  const generation = detail.wagentShared?.generation;
  const nativeId = detail.wagentNativeSessionId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- read choices for the snapshot the user opened, ignoring late responses
  useEffect(() => {
    if (!actions.runtime || !generation || !nativeId) return;
    let closed = false;
    void call({ op: "runtime", connection, sessionId: detail.id, generation, nativeId }).then(
      (result) => {
        if (closed) return;
        if (result.type === "runtime" && result.options.expectedGeneration === generation)
          setOptions(result.options);
        else setError(result.type === "error" ? result.code : "conflict");
      },
    );
    return () => {
      closed = true;
    };
  }, [actions.runtime, connection, detail.id, generation, nativeId]);

  const live = options && wagentLiveSettings(options);
  const current =
    options?.currentSettingsSource === "live"
      ? options.currentSettings
      : (detail.interaction?.settings ?? options?.currentSettings);
  const baseModel =
    current?.effectiveModel ??
    current?.model ??
    detail.wagentModelState?.currentModelId ??
    detail.wagentRuntime?.model;
  const baseEffort =
    current?.effectiveEffort ??
    current?.effort ??
    detail.wagentEffortState?.currentEffort ??
    detail.wagentRuntime?.effort;
  const selected = model ?? baseModel;
  const entry = options?.models.find((m) => m.model === selected || m.id === selected);
  const models =
    options?.models.map((m) => ({
      value: m.model,
      label: m.displayName || m.model,
      disabled: !m.supportedReasoningEfforts.length,
    })) ??
    detail.wagentModelState?.availableModels.map((m) => ({ value: m.id, label: m.label })) ??
    [];
  const efforts =
    entry?.supportedReasoningEfforts.map((e) => ({ value: e.id, label: e.id })) ??
    detail.wagentEffortState?.availableEfforts.map((e) => ({ value: e.id, label: e.label })) ??
    [];
  const selectedEffort =
    effort ??
    (efforts.some((e) => e.value === baseEffort)
      ? baseEffort
      : entry
        ? (efforts.find((e) => e.value === entry.defaultReasoningEffort)?.value ??
          efforts[0]?.value)
        : undefined);
  const tiers = entry?.serviceTiers ?? [];
  const currentTier = tier === undefined ? current?.serviceTier : tier;
  const modes = options?.collaborationModes ?? [];
  const loading = actions.runtime && !error && !options;
  const editable = permissions
    ? Boolean(live || actions.permission)
    : (live && (models.length > 0 || modes.length > 0)) || actions.model || actions.effort;
  const changedModel = model !== undefined && model !== baseModel;
  const changedEffort = effort !== undefined && effort !== baseEffort;
  const { permissionProfile, approvalPolicy, approvalsReviewer } = edits;
  const previousPermission = detail.wagentPermissionState?.currentPermission;
  const settings = permissions
    ? {
        ...(permissionProfile && { permissionProfile }),
        ...(approvalPolicy && { approvalPolicy }),
        ...(approvalsReviewer && { approvalsReviewer }),
      }
    : {
        ...((changedModel || changedEffort) &&
          entry &&
          selectedEffort && { model: entry.model, effort: selectedEffort }),
        ...(tier !== undefined && tier !== current?.serviceTier && { serviceTier: tier }),
        ...(mode && mode !== current?.mode && { mode }),
      };
  const change: WagentChange | null = live
    ? Object.keys(settings).length
      ? { kind: "run-settings", settings }
      : null
    : permissions && permissionProfile && previousPermission
      ? { kind: "set-permission", value: permissionProfile, previousPermission }
      : changedModel
        ? { kind: "set-model", value: model }
        : changedEffort
          ? { kind: "set-effort", value: effort }
          : null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogPopup showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{permissions ? gt`Permissions` : <T>Model and reasoning</T>}</DialogTitle>
          <DialogDescription>{detail.title}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {error ? (
            <ProblemNotice code={error} />
          ) : loading ? (
            <Spinner />
          ) : !editable ? (
            <p className="text-sm text-muted-foreground">
              <T>WAgent is not offering changes for this session right now.</T>
            </p>
          ) : permissions ? (
            <WagentPermissions
              options={options}
              current={current}
              native={detail.wagentPermissionState}
              busy={busy}
              value={edits}
              onChange={setEdits}
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {(live || actions.model) && models.length > 0 && (
                <WagentPicker
                  label={gt`Model`}
                  choices={models}
                  value={entry?.model ?? selected ?? ""}
                  disabled={busy || (!live && changedEffort)}
                  onChange={(value) => {
                    setModel(value);
                    setEffort(undefined);
                    setTier(undefined);
                  }}
                />
              )}
              {(live || actions.effort) && efforts.length > 0 && (
                <WagentPicker
                  label={gt`Reasoning effort`}
                  value={selectedEffort ?? ""}
                  choices={efforts}
                  disabled={busy || (!live && changedModel)}
                  onChange={setEffort}
                />
              )}
              {live && tiers.length > 0 && (
                <WagentPicker
                  label={gt`Speed`}
                  disabled={busy}
                  choices={[
                    { value: "default", label: gt`Standard` },
                    ...tiers.map((t) => ({ value: t.id, label: t.name })),
                  ]}
                  value={
                    tiers.some((t) => t.id === currentTier) ? (currentTier ?? "default") : "default"
                  }
                  onChange={(value) => setTier(value === "default" ? null : value)}
                />
              )}
              {live && modes.length > 0 && (
                <WagentPicker
                  label={gt`Mode`}
                  disabled={busy}
                  choices={modes.map((m) => ({ value: m.id, label: m.name }))}
                  value={mode ?? current?.mode ?? ""}
                  onChange={setMode}
                />
              )}
              {actions.model && actions.effort && (
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  <T>
                    Save one change at a time. Model changes can update the available reasoning
                    levels.
                  </T>
                </p>
              )}
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost-muted" disabled={busy} onClick={onWeb}>
            <T>Open WAgent Web</T>
          </Button>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button
            disabled={!editable || busy || !change}
            onClick={() => {
              if (change) onSave(change);
            }}
          >
            {busy && <Spinner />}
            {permissionProfile === ":danger-full-access" ||
            permissionProfile === "bypassPermissions" ? (
              gt`Confirm full access`
            ) : (
              <T>Save</T>
            )}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
