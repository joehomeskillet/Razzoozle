import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useId,
  type PropsWithChildren,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"

interface ConfigFieldContextValue {
  inputId: string
  descriptionId?: string
}

const ConfigFieldContext = createContext<ConfigFieldContextValue | null>(null)

export const useConfigField = () => useContext(ConfigFieldContext)

interface LabelProps {
  icon?: ReactNode
  label: string
  unit?: string
  htmlFor?: string
}

const Label = ({ icon, label, unit, htmlFor }: LabelProps) => {
  const { t } = useTranslation("common")
  const field = useConfigField()
  const targetId = htmlFor ?? field?.inputId
  const shownUnit = unit ?? t("common:seconds")

  return (
    <label
      htmlFor={targetId}
      className="cursor-pointer self-end text-xs font-medium text-ink-muted"
    >
      {icon}
      {label}{" "}
      <span className="text-xs font-normal whitespace-nowrap text-ink-subtle">({shownUnit})</span>
    </label>
  )
}

const Description = ({ children }: { children: ReactNode }) => {
  const field = useConfigField()

  return (
    <p id={field?.descriptionId} className="text-xs text-ink-subtle">
      {children}
    </p>
  )
}

/** Follows the labels of all fields in the grid, so the inputs share one line. */
const Control = ({ children }: PropsWithChildren) => (
  <div className="order-1 flex min-w-0 flex-col gap-1">{children}</div>
)

/** One column of a grid: its label is as high as the tallest label beside it. */
const ConfigField = ({ children }: PropsWithChildren) => {
  const baseId = useId()
  const inputId = `${baseId}-input`
  const hasDescription = Children.toArray(children).some(
    (child) => isValidElement(child) && child.type === Description,
  )
  const descriptionId = hasDescription ? `${baseId}-desc` : undefined

  return (
    <ConfigFieldContext.Provider value={{ inputId, descriptionId }}>
      <div className="contents">{children}</div>
    </ConfigFieldContext.Provider>
  )
}

ConfigField.Label = Label
ConfigField.Control = Control
ConfigField.Description = Description

export default ConfigField
