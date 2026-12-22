'use client';

interface SwitchProps {
  enabled: boolean;
  onChange: () => void;
  label: string;
  disabled?: boolean;
}

export function Switch({ enabled, onChange, label, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={label}
      onClick={onChange}
      disabled={disabled}
      className="switch"
    />
  );
}
