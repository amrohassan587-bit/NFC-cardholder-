interface ToggleProps {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
}

/** Accessible on/off switch shared by the settings rows. */
export function Toggle({ checked, onChange, label }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch${checked ? ' on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="knob" />
    </button>
  )
}
