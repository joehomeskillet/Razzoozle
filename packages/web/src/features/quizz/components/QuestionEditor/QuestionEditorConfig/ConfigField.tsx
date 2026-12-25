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
  icon: ReactNode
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
      className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-[var(--ink-muted)]"
    >
      {icon}
      {label}
      <span className="text-xs font-normal text-[var(--ink-subtle)]">({shownUnit})</span>
    </label>
  )
}

const Description = ({ children }: { children: ReactNode }) => {
  const field = useConfigField()

  return (
    <p id={field?.descriptionId} className="text-xs text-[var(--ink-subtle)]">
      {children}
    </p>
  )
}

const ConfigField = ({ children }: PropsWithChildren) => {
  const baseId = useId()
  const inputId = `${baseId}-input`
  const hasDescription = Children.toArray(children).some(
    (child) => isValidElement(child) && child.type === Description,
  )
  const descriptionId = hasDescription ? `${baseId}-desc` : undefined

  return (
    <ConfigFieldContext.Provider value={{ inputId, descriptionId }}>
      <div className="flex flex-col gap-1.5">{children}</div>
    </ConfigFieldContext.Provider>
  )
}

ConfigField.Label = Label
ConfigField.Description = Description

export default ConfigField
