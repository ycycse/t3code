import {
  wagentPermissionChoices,
  type WagentChange,
  type WagentDetail,
  type WagentRuntimeOptions,
  type WagentCreation,
  type WagentSessionOptions,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { WagentPicker } from "./WagentPicker";

export function usePermissionLabel() {
  const gt = useGT();
  const labels: Record<string, string> = {
    ":workspace": gt`Workspace`,
    ":read-only": gt`Read-only`,
    ":danger-full-access": gt`Full access`,
    "workspace-write": gt`Workspace`,
    "read-only": gt`Read-only`,
    "danger-full-access": gt`Full access`,
    "on-request": gt`On request`,
    untrusted: gt`Ask for untrusted actions`,
    never: gt`Never ask`,
    user: gt`Review myself`,
    auto_review: gt`Automatic review`,
    guardian_subagent: gt`Automatic review (guardian)`,
    granular: gt`Custom policy`,
  };
  return (value: string) => (Object.hasOwn(labels, value) ? labels[value]! : value);
}

function PermissionField<V extends string>({
  label,
  values,
  current,
  value,
  disabled,
  onChange,
}: {
  label: string;
  values: readonly V[];
  current?: string | null | undefined;
  value?: string | undefined;
  disabled: boolean;
  onChange: (v: V | undefined) => void;
}) {
  const gt = useGT();
  const name = usePermissionLabel();
  const choices: { value: string; label: string }[] = values.map((id) => ({
    value: id,
    label: name(id),
  }));
  if (!current || !choices.some((c) => c.value === current))
    choices.unshift({
      value: current || "__default__",
      label: current ? name(current) : gt`Default`,
    });
  return (
    <WagentPicker
      label={label}
      value={value || current || "__default__"}
      choices={choices}
      disabled={disabled || choices.length < 2}
      onChange={(id) => onChange(id === current ? undefined : values.find((v) => v === id))}
    />
  );
}

function AccessWarning({
  profile,
  policy,
}: {
  profile?: string | null | undefined;
  policy?: string | undefined;
}) {
  return (
    <>
      {(profile === ":danger-full-access" || profile === "danger-full-access") && (
        <p className="text-xs text-warning-foreground">
          <T>Full access allows network access and changes outside the workspace.</T>
        </p>
      )}
      {policy === "never" && (
        <p className="text-xs text-muted-foreground">
          <T>Actions that require approval will be blocked.</T>
        </p>
      )}
    </>
  );
}

export type PermissionEdits = Pick<
  Extract<WagentChange, { kind: "run-settings" }>["settings"],
  "permissionProfile" | "approvalPolicy" | "approvalsReviewer"
>;

export function WagentPermissions({
  options,
  native,
  current,
  busy,
  value,
  onChange,
}: {
  options: WagentRuntimeOptions | undefined;
  native: WagentDetail["wagentPermissionState"];
  current: WagentRuntimeOptions["currentSettings"];
  busy: boolean;
  value: PermissionEdits;
  onChange: (edits: PermissionEdits) => void;
}) {
  const gt = useGT();
  const { permissionProfile, approvalPolicy, approvalsReviewer } = value;
  const previousPermission = native?.currentPermission;
  const policy =
    typeof current?.approvalPolicy === "object" && current.approvalPolicy
      ? "granular"
      : current?.approvalPolicy;
  const choices = options && wagentPermissionChoices(options);
  const profile = permissionProfile ?? current?.permissionProfile;
  const description = options?.permissionProfiles?.find((p) => p.id === profile)?.description;
  return (
    <div className="grid gap-4">
      {choices ? (
        <>
          <PermissionField
            label={gt`Sandbox`}
            values={choices.permissionProfile}
            value={permissionProfile}
            current={current?.permissionProfile}
            disabled={busy}
            onChange={(permissionProfile) => onChange({ ...value, permissionProfile })}
          />
          {description && <p className="-mt-2 text-xs text-muted-foreground">{description}</p>}
          <PermissionField
            label={gt`Approval policy`}
            values={choices.approvalPolicy}
            value={approvalPolicy}
            current={policy}
            disabled={busy}
            onChange={(approvalPolicy) => onChange({ ...value, approvalPolicy })}
          />
          <PermissionField
            label={gt`Reviewer`}
            values={choices.approvalsReviewer}
            value={approvalsReviewer}
            current={current?.approvalsReviewer}
            disabled={busy}
            onChange={(approvalsReviewer) => onChange({ ...value, approvalsReviewer })}
          />
          <AccessWarning profile={profile} policy={approvalPolicy ?? policy ?? undefined} />
          <p className="text-xs text-muted-foreground">
            <T>
              Sandbox and policy changes start next turn. Changing the reviewer leaves pending
              requests with their current reviewer.
            </T>
          </p>
        </>
      ) : (
        native && (
          <>
            <WagentPicker
              label={gt`Permissions`}
              disabled={busy}
              choices={native.availablePermissions.map((p) => ({ value: p.id, label: p.label }))}
              value={permissionProfile ?? previousPermission ?? ""}
              onChange={(v) =>
                onChange({ permissionProfile: v === previousPermission ? undefined : v })
              }
            />
            {permissionProfile && (
              <p className="text-xs text-warning-foreground">
                {previousPermission} → {permissionProfile}
              </p>
            )}
          </>
        )
      )}
    </div>
  );
}

type Launch = NonNullable<WagentCreation["launchSettings"]>;
export function WagentLaunchPermissions({
  harness,
  options,
  value,
  onChange,
  busy,
}: {
  harness: WagentCreation["harness"];
  options: WagentSessionOptions;
  value: Launch;
  onChange: (v: Launch) => void;
  busy: boolean;
}) {
  const gt = useGT();
  const codex = harness === "codex";
  const has = (key: keyof Launch) => options.launchSettingKeys?.includes(key) ?? codex;
  const sandbox = has("sandboxMode") && (codex || harness === "antigravity");
  const mode = has("permissionMode") && (harness === "claude" || harness === "antigravity");
  if (!sandbox && !mode && !(codex && (has("approvalPolicy") || has("approvalsReviewer"))))
    return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer">
        <T>Permissions</T>
      </summary>
      <div className="mt-3 grid gap-3">
        {sandbox && (
          <PermissionField
            label={gt`Sandbox`}
            disabled={busy}
            values={
              codex
                ? (["read-only", "workspace-write", "danger-full-access"] as const)
                : (["enabled"] as const)
            }
            value={value.sandboxMode}
            onChange={(sandboxMode) => onChange({ ...value, sandboxMode })}
          />
        )}
        {codex && has("approvalPolicy") && (
          <PermissionField
            label={gt`Approval policy`}
            disabled={busy}
            values={["untrusted", "on-request", "never"] as const}
            value={value.approvalPolicy}
            onChange={(approvalPolicy) => onChange({ ...value, approvalPolicy })}
          />
        )}
        {codex && has("approvalsReviewer") && (
          <PermissionField
            label={gt`Reviewer`}
            disabled={busy}
            values={["user", "auto_review"] as const}
            value={value.approvalsReviewer}
            onChange={(approvalsReviewer) => onChange({ ...value, approvalsReviewer })}
          />
        )}
        {mode && (
          <PermissionField
            label={gt`Permissions`}
            disabled={busy}
            values={
              harness === "claude"
                ? (["default", "acceptEdits", "plan", "dontAsk", "auto"] as const)
                : (["default", "accept-edits", "plan"] as const)
            }
            value={value.permissionMode}
            onChange={(permissionMode) => onChange({ ...value, permissionMode })}
          />
        )}
        <AccessWarning profile={value.sandboxMode} policy={value.approvalPolicy} />
      </div>
    </details>
  );
}
