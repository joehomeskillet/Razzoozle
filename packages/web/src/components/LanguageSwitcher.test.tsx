// Vitest runs in node: Radix is stubbed as always open, i18next and its texts are real.
import type { PropsWithChildren } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"

import LanguageSwitcher from "@razzoozle/web/components/LanguageSwitcher"
import de from "@razzoozle/web/locales/de/common.json"
import zh from "@razzoozle/web/locales/zh/common.json"

vi.mock("@radix-ui/react-select", () => {
  const Pass = ({ children }: PropsWithChildren) => <>{children}</>
  return {
    Root: Pass,
    Portal: Pass,
    Content: Pass,
    Viewport: Pass,
    ItemText: Pass,
    Value: Pass,
    Trigger: ({ children }: PropsWithChildren) => <button type="button">{children}</button>,
    Item: ({ children }: PropsWithChildren) => <div role="option">{children}</div>,
  }
})

const render = async (lng: string, entry = false) => {
  const i18n = createInstance()
  await i18n.init({ lng, resources: { de: { common: de }, zh: { common: zh } } })
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <LanguageSwitcher entry={entry} />
    </I18nextProvider>,
  )
  return {
    trigger: /<button[^>]*>.*?<\/svg>([^<]*)/.exec(html)?.[1],
    options: [...html.matchAll(/role="option">([^<]*)</g)].map(([, name]) => name),
  }
}

it.each(["de", "zh"])("jede Sprache in ihrer Sprache (%s)", async (lng) => {
  expect((await render(lng)).options).toEqual([
    "Deutsch", "English", "Español", "Français", "Italiano", "中文",
  ])
})

it("names the current language on the entry page and shortens it in the console", async () => {
  expect((await render("de", true)).trigger).toBe("Deutsch")
  expect((await render("zh", true)).trigger).toBe("中文")
  expect((await render("zh")).trigger).toBe("ZH")
})
