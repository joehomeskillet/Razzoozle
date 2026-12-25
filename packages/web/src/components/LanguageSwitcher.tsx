import * as Select from "@radix-ui/react-select"
import clsx from "clsx"
import { Globe } from "lucide-react"
import { useTranslation } from "react-i18next"
import { popoverContentClass, popoverItemClass } from "./manager/popover"

const LANGUAGES = [
  { code: "de", label: "common:language.de" },
  { code: "en", label: "common:language.en" },
  { code: "es", label: "common:language.es" },
  { code: "fr", label: "common:language.fr" },
  { code: "it", label: "common:language.it" },
  { code: "zh", label: "common:language.zh" },
]

const LanguageSwitcher = ({ consoleTheme = false }: { consoleTheme?: boolean }) => {
  const { t, i18n } = useTranslation()
  const normalizedLanguage = i18n.language.slice(0, 2)

  return (
    <Select.Root
      value={normalizedLanguage}
      onValueChange={(lang) => i18n.changeLanguage(lang)}
    >
      <Select.Trigger
        className={clsx(
          "flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-surface px-2 py-1.5 text-sm font-semibold transition-colors duration-150 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
          consoleTheme ? "text-ink hover:bg-surface-2" : "text-field-ink hover:bg-field-cream",
        )}
      >
        <Globe className="size-4" />
        <Select.Value>{normalizedLanguage.toUpperCase()}</Select.Value>
      </Select.Trigger>

      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={4}
          className={clsx(
            "z-50 min-w-32 overflow-hidden",
            consoleTheme
              ? popoverContentClass
              : "rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] shadow-[var(--shadow-flat)]",
          )}
        >
          <Select.Viewport className="p-1">
            {LANGUAGES.map((l) => (
              <Select.Item
                key={l.code}
                value={l.code}
                className={clsx(
                  "outline-none data-[state=checked]:font-semibold",
                  consoleTheme
                    ? popoverItemClass
                    : "flex min-h-11 cursor-pointer items-center rounded-sm px-3 py-1.5 text-sm text-answer-text hover:bg-[color-mix(in_srgb,white_95%,black)] focus:bg-[color-mix(in_srgb,white_95%,black)]",
                )}
              >
                <Select.ItemText>{t(l.label)}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  )
}

export default LanguageSwitcher
