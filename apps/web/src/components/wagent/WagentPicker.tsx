import { useGT } from "gt-react";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";

export function WagentPicker({
  label,
  value,
  choices,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  choices: { value: string; label: string; disabled?: boolean }[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const gt = useGT();
  return (
    <div className="grid min-w-0 gap-1.5 text-sm">
      <span>{label}</span>
      <Select
        items={choices}
        value={value || null}
        disabled={disabled}
        onValueChange={(next) => {
          if (next) onChange(next);
        }}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue placeholder={gt`Select…`} />
        </SelectTrigger>
        <SelectPopup>
          {choices.map((item) => (
            <SelectItem key={item.value} value={item.value} disabled={item.disabled ?? false}>
              {item.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  );
}
