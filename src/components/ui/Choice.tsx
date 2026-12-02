import { useId, type ReactNode } from "react"

/**
 * Warm Roast select / checkbox / radio.
 *
 * The native controls are kept (keyboard, screen reader and mobile pickers come free) but their chrome is
 * replaced by the design system, so nothing renders in the browser's blue default any more.
 * `Select` themes the closed control; the popup list itself stays native and cannot be themed, so
 * `index.css` keeps the option colours readable instead.
 */
import { selectClass } from "./Field"

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectProps {
  /** Visible label. Without it the select is labelled by `aria-label`. */
  label?: string
  value: string
  onChange: (next: string) => void
  options: SelectOption[]
  placeholder?: string
  disabled?: boolean
  hint?: string
  error?: string
  className?: string
  /** Compact height for toolbars and table headers. */
  dense?: boolean
  id?: string
  "aria-label"?: string
}

/** Labelled select with the shared control chrome. */
export function Select({
  label,
  value,
  onChange,
  options,
  placeholder,
  disabled,
  hint,
  error,
  className = "",
  dense = false,
  id,
  "aria-label": ariaLabel,
}: SelectProps) {
  const generated = useId()
  const fieldId = id ?? `s-${generated}`
  const describedBy = error ? `${fieldId}-err` : hint ? `${fieldId}-hint` : undefined
  return (
    <div className={label ? "" : "w-full"}>
      {label && (
        <label htmlFor={fieldId} className="mb-1.5 block text-sm font-medium text-text-primary">
          {label}
        </label>
      )}
      <select
        id={fieldId}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={!!error}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
        className={`${selectClass} ${dense ? "!min-h-10 !py-1.5" : ""} ${error ? "!border-state-danger" : ""} ${className}`}
      >
        {placeholder !== undefined && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && !error && (
        <p id={`${fieldId}-hint`} className="mt-1 text-xs text-text-secondary">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${fieldId}-err`} className="mt-1 text-xs text-state-danger">
          {error}
        </p>
      )}
    </div>
  )
}

export interface CheckboxProps {
  checked: boolean
  onChange: (next: boolean) => void
  children?: ReactNode
  label?: string
  disabled?: boolean
  className?: string
  /** Accessible name when the visual label is only an icon. */
  "aria-label"?: string
}

/** A single checkbox on the Warm Roast ink box. */
export function Checkbox({ checked, onChange, children, label, disabled, className = "", "aria-label": ariaLabel }: CheckboxProps) {
  const input = (
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      aria-label={children ? undefined : (ariaLabel ?? label)}
      onChange={(e) => onChange(e.target.checked)}
      className={`aicos-check ${className}`}
    />
  )
  if (!children) return input
  return (
    <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-text-primary">
      {input}
      <span className="min-w-0">{children}</span>
    </label>
  )
}

export interface RadioOption {
  value: string
  label: string
  hint?: string
  disabled?: boolean
}

export interface RadioGroupProps {
  name: string
  value: string
  onChange: (next: string) => void
  options: RadioOption[]
  label?: string
  className?: string
}

/** A radio group on the Warm Roast ink dot. */
export function RadioGroup({ name, value, onChange, options, label, className = "" }: RadioGroupProps) {
  return (
    <fieldset className={className}>
      {label && <legend className="mb-2 text-sm font-medium text-text-primary">{label}</legend>}
      <div className="flex flex-wrap gap-3">
        {options.map((o) => (
          <label key={o.value} className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-text-primary">
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              disabled={o.disabled}
              onChange={() => onChange(o.value)}
              className="aicos-radio"
            />
            <span className="min-w-0">
              {o.label}
              {o.hint && <span className="mt-0.5 block text-xs text-text-secondary">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export interface SwitchProps {
  checked: boolean
  onChange: (next: boolean) => void
  label?: string
  disabled?: boolean
  className?: string
  "aria-label"?: string
}

/** A pill switch in the Warm Roast palette. */
export function Switch({ checked, onChange, label, disabled, className = "", "aria-label": ariaLabel }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel ?? label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`aicos-switch ${checked ? "aicos-switch-on" : "aicos-switch-off"} ${className}`}
    >
      <span aria-hidden className="aicos-switch-knob" />
    </button>
  )
}
