import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"
import de from "@razzoozle/web/locales/de/game.json"
import en from "@razzoozle/web/locales/en/game.json"
import es from "@razzoozle/web/locales/es/game.json"
import fr from "@razzoozle/web/locales/fr/game.json"
import itGame from "@razzoozle/web/locales/it/game.json"
import zh from "@razzoozle/web/locales/zh/game.json"
import EmojiPinInput from "./EmojiPinInput"

const { search } = vi.hoisted(() => ({ search: { query: "" } }))

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>()
  return {
    ...react,
    useState(initial: unknown) {
      // SSR has no effects or interactions. Seed the loaded picker state.
      if (Array.isArray(initial)) initial = [{ emoji: "🐱", label: "katze" }]
      if (initial === true) initial = false
      if (initial === null) initial = 0
      if (initial === "") initial = search.query
      return react.useState(initial)
    },
  }
})

it.each([
  ["de", de, "katze", "Katzengesicht"],
  ["en", en, "cat", "cat face"],
  ["es", es, "gato", "cara de gato"],
  ["fr", fr, "chat", "tête de chat"],
  ["it", itGame, "gatto", "muso di gatto"],
  ["zh", zh, "猫", "猫脸"],
] as const)("finds and displays the emoji by its name in %s", async (lng, game, query, name) => {
  const i18n = createInstance()
  await i18n.init({ lng, resources: { [lng]: { game } } })
  search.query = query
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <EmojiPinInput value={["", "", "", ""]} onChange={vi.fn()} />
    </I18nextProvider>,
  )
  expect(html).toContain(`>${name}</span>`)
  const slotLabel = i18n.t("game:emojiPin.slotAria", { slot: 1, emoji: game.emojiPin.emptySlot })
  expect(html).toContain(`aria-label="${slotLabel}"`)
})
