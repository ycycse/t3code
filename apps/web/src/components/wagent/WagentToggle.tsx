import { useGT } from "gt-react";
import { useState } from "react";
import {
  persistClientSettingsUpdate,
  useClientSettings,
  useClientSettingsHydrated,
} from "../../hooks/useSettings";
import { SettingsRow } from "../settings/settingsLayout";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { deactivateWagent } from "./store";
import { WagentIcon } from "./WagentIcon";

export function WagentToggle() {
  const gt = useGT();
  const enabled = useClientSettings((s) => s.wagentEnabled);
  const hydrated = useClientSettingsHydrated();
  const [saving, setSaving] = useState(false);
  const change = async (next: boolean) => {
    setSaving(true);
    try {
      await persistClientSettingsUpdate((settings) => ({ ...settings, wagentEnabled: next }));
      if (!next) deactivateWagent();
    } catch {
      toastManager.add({ type: "error", title: gt`Your settings could not be saved. Try again.` });
    }
    setSaving(false);
  };
  if (!hydrated) return null;
  return (
    <SettingsRow
      title={
        enabled ? (
          <span className="inline-flex items-center gap-2">
            <WagentIcon />
            {gt`WAgent`}
          </span>
        ) : (
          gt`Shared sessions`
        )
      }
      control={
        <Switch
          aria-label={gt`Shared sessions`}
          checked={enabled}
          disabled={saving}
          onCheckedChange={change}
        />
      }
    />
  );
}
