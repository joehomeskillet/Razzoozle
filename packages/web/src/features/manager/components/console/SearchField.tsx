import { Search } from "lucide-react"
import Input from "@razzoozle/web/components/Input"

export interface SearchFieldProps {
  /** Input id — also links the sr-only label. */
  id: string
  value: string
  /** Fired with the raw input string. */
  onChange: (value: string) => void
  /** Placeholder text (already translated). */
  placeholder: string
  /**
   * Accessible name for the field (sr-only label). Defaults to the
   * placeholder, which all manager search fields phrase as an instruction.
   */
  label?: string
  className?: string
}

/**
 * SearchField — 100% Token-compliant Admin Console component.
 * Scaffolded via `pnpm g:console SearchField`.
 *
 * The ONE manager search input (leading Search glyph + shared `Input`),
 * extracted from the ConfigResults precedent so Spielen / Quiz / Ergebnisse /
 * Klassen / Schülerverwaltung / Medien / Katalog all render the identical
 * field instead of per-tab variants with and without the icon.
 * Presentational; all strings/handlers are passed in.
 */
export function SearchField({
  id,
  value,
  onChange,
  placeholder,
  label,
  className,
}: SearchFieldProps) {
  return (
    <div className={className ?? "relative flex-1"}>
      <Search
        className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-[var(--ink-faint)]"
        aria-hidden
      />
      <label htmlFor={id} className="sr-only">
        {label ?? placeholder}
      </label>
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="min-h-11 w-full rounded-[var(--radius-theme)] pl-10"
      />
    </div>
  )
}

export default SearchField
