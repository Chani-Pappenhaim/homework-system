import { useId, type ReactNode } from 'react';

/**
 * A checkbox with its label and an explanation that shows only while it is ticked,
 * so a long form stays short. The explanation is linked to the checkbox for screen readers.
 */
export function CheckboxOption({ checked, onChange, label, hint, disabled }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  /** Shown only while the box is ticked. */
  hint?: ReactNode;
  disabled?: boolean;
}) {
  const hintId = useId();
  const showHint = checked && Boolean(hint);
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        aria-describedby={showHint ? hintId : undefined}
        className="mt-1 accent-ink"
      />
      <span>
        {label}
        {showHint && <span id={hintId} className="block text-xs text-ink-soft">{hint}</span>}
      </span>
    </label>
  );
}
