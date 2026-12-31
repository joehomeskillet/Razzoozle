import * as Select from "@radix-ui/react-select"
import clsx from "clsx"
import { ChevronDown, Globe } from "lucide-react"
import { useTranslation } from "react-i18next"
import { popoverContentClass, popoverItemClass } from "./manager/popover"

// Each language in its own words, so it can be found from any other language.
const LANGUAGES = [
  { code: "de", name: "Deutsch" },
  { code: "en", name: "English" },
  { code: "es", name: "Español" },
  { code: "fr", name: "Français" },
  { code: "it", name: "Italiano" },
  { code: "zh", name: "中文" },
]

const LanguageSwitcher = ({ consoleTheme = false, entry = false }: { consoleTheme?: boolean; entry?: boolean }) => {
  const { t, i18n } = useTranslation()
  const normalizedLanguage = i18n.language.slice(0, 2)
  const shortName = normalizedLanguage.toUpperCase()
  const ownName = LANGUAGES.find((l) => l.code === normalizedLanguage)?.name ?? shortName

  return (
    <Select.Root
      value={normalizedLanguage}
      onValueChange={(lang) => i18n.changeLanguage(lang)}
    >
      <Select.Trigger
        aria-label={t("common:language.label")}
        className={clsx(
          "flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-surface px-2 py-1.5 text-sm font-semibold transition-colors duration-150",
          consoleTheme ? "text-ink hover:bg-surface-2" : "border-2 border-hairline text-field-ink hover:bg-field-cream",
        )}
      >
        <Globe className="size-4" aria-hidden />
        <Select.Value>{entry ? ownName : shortName}</Select.Value>
        {entry && <ChevronDown aria-hidden className="size-4" />}
      </Select.Trigger>

      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={4}
          className={clsx(
            "z-50 min-w-32 overflow-hidden",
            entry
              ? "entry-languages rounded-lg border-2 border-hairline bg-surface p-0.5"
              : consoleTheme
                ? popoverContentClass
                : "rounded-lg border-2 border-hairline bg-surface",
          )}
        >
          <Select.Viewport className="p-1">
            {LANGUAGES.map((l) => (
              <Select.Item
                key={l.code}
                value={l.code}
                lang={l.code}
                className={clsx(
                  "outline-none data-[state=checked]:font-semibold",
                  entry
                    ? "flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-sm"
                    : consoleTheme
                      ? popoverItemClass
                      : "flex min-h-11 cursor-pointer items-center rounded-sm px-3 py-1.5 text-sm text-answer-text hover:bg-surface-2 focus:bg-surface-2",
                )}
              >
                <Select.ItemText>{l.name}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  )
}

export default LanguageSwitcher
