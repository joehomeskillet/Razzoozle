import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"
import de from "@razzoozle/web/locales/de/join.json"
import en from "@razzoozle/web/locales/en/join.json"
import es from "@razzoozle/web/locales/es/join.json"
import fr from "@razzoozle/web/locales/fr/join.json"
import itJoin from "@razzoozle/web/locales/it/join.json"
import zh from "@razzoozle/web/locales/zh/join.json"
import EmojiPinInput from "./EmojiPinInput"

const catEntry = { emoji: "🐱", label: "katze" }

const { search } = vi.hoisted(() => ({
  search: {
    query: "",
    entries: [{ emoji: "🐱", label: "katze" }] as { emoji: string; label: string }[],
  },
}))

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>()
  return {
    ...react,
    useState(initial: unknown) {
      // SSR has no effects or interactions. Seed the loaded picker state.
      let seeded = initial
      if (Array.isArray(seeded)) seeded = search.entries
      if (seeded === true) seeded = false
      if (seeded === null) seeded = 0
      if (seeded === "") seeded = search.query
      return react.useState(seeded)
    },
  }
})

it.each([
  ["de", de, "katze", "Katzengesicht"],
  ["en", en, "cat", "cat face"],
  ["es", es, "gato", "cara de gato"],
  ["fr", fr, "chat", "tête de chat"],
  ["it", itJoin, "gatto", "muso di gatto"],
  ["zh", zh, "猫", "猫脸"],
] as const)("finds and displays the emoji by its name in %s", async (lng, join, query, name) => {
  const i18n = createInstance()
  await i18n.init({ lng, resources: { [lng]: { join } } })
  search.query = query
  search.entries = [catEntry]
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <EmojiPinInput value={["", "", "", ""]} onChange={vi.fn()} />
    </I18nextProvider>,
  )
  expect(html).toContain(`aria-label="${name}"`)
  const slotLabel = i18n.t("join:emojiPin.slotAria", { slot: 1, emoji: join.emojiPin.emptySlot })
  expect(html).toContain(`aria-label="${slotLabel}"`)
})

it("finds león when the search is leon", async () => {
  const i18n = createInstance()
  await i18n.init({ lng: "es", resources: { es: { join: es } } })
  search.query = "leon"
  search.entries = [{ emoji: "🦁", label: "lion" }]
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <EmojiPinInput value={["", "", "", ""]} onChange={vi.fn()} />
    </I18nextProvider>,
  )
  expect(html).toContain('aria-label="león"')
})

it("finds a name that uses a typographic apostrophe", async () => {
  const i18n = createInstance()
  await i18n.init({ lng: "fr", resources: { fr: { join: fr } } })
  search.query = "medaille d'or"
  search.entries = [{ emoji: "🥇", label: "gold medal" }]
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <EmojiPinInput value={["", "", "", ""]} onChange={vi.fn()} />
    </I18nextProvider>,
  )
  expect(html).toContain(`aria-label="${fr.emojiPin.names["🥇"]}"`)
})

it("finds Fussball when the search uses ß or ẞ", async () => {
  const i18n = createInstance()
  await i18n.init({ lng: "de", resources: { de: { join: de } } })
  search.entries = [{ emoji: "⚽", label: "soccer ball" }]

  for (const query of ["fußball", "FUẞBALL"]) {
    search.query = query
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <EmojiPinInput value={["", "", "", ""]} onChange={vi.fn()} />
      </I18nextProvider>,
    )
    expect(html).toContain(`aria-label="${de.emojiPin.names["⚽"]}"`)
  }
})

it("shows the pin error in ink on the soft wrong background with a warning icon", async () => {
  const i18n = createInstance()
  await i18n.init({ lng: "de", resources: { de: { join: de } } })
  search.query = ""
  search.entries = [catEntry]
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <EmojiPinInput value={["", "", "", ""]} onChange={vi.fn()} error="Falscher Pin" />
    </I18nextProvider>,
  )
  const alert = /<div[^>]*id="emoji-pin-error"[^>]*>[\s\S]*?<\/div>/.exec(html)
  expect(alert).toBeTruthy()
  expect(alert?.[0]).toContain("text-field-ink")
  expect(alert?.[0]).toContain("bg-state-wrong-soft")
  expect(alert?.[0]).toContain("<svg")
  expect(alert?.[0]).not.toContain("text-state-wrong")
  expect(alert?.[0]).toContain("Falscher Pin")
})
