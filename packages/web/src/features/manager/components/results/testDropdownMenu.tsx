import { createContext, useContext, type ReactNode } from "react"

// The DOM shim has no layout, so Radix cannot place its menu. These stand-ins
// show the entries at once and call the same handlers.
const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
const RadioContext = createContext<{ value: string; onValueChange: (value: string) => void }>({
  value: "",
  onValueChange: () => {},
})

export const dropdownMenu = {
  Root: Pass,
  Trigger: Pass,
  Portal: Pass,
  Content: Pass,
  Label: Pass,
  ItemIndicator: () => null,
  Separator: () => null,
  Item: ({ children, onSelect }: { children?: ReactNode; onSelect: () => void }) => (
    <button type="button" onClick={() => onSelect()}>{children}</button>
  ),
  RadioGroup: ({ children, value, onValueChange }: {
    children?: ReactNode
    value: string
    onValueChange: (value: string) => void
  }) => <RadioContext value={{ value, onValueChange }}>{children}</RadioContext>,
  RadioItem: ({ children, value }: { children?: ReactNode; value: string }) => {
    const group = useContext(RadioContext)
    return (
      <button
        type="button"
        role="menuitemradio"
        aria-checked={group.value === value}
        onClick={() => group.onValueChange(value)}
      >
        {children}
      </button>
    )
  },
}
