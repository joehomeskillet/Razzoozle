// The server picks the highlight; its key must have a text in every language.
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import PlayerFinished from "@razzoozle/web/features/game/components/states/PlayerFinished"
import de from "@razzoozle/web/locales/de/game.json"
import en from "@razzoozle/web/locales/en/game.json"
import es from "@razzoozle/web/locales/es/game.json"
import fr from "@razzoozle/web/locales/fr/game.json"
import it_ from "@razzoozle/web/locales/it/game.json"
import zh from "@razzoozle/web/locales/zh/game.json"
import { createInstance } from "i18next"
import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { expect, it } from "vitest"

const binding = readFileSync(
  new URL("../../../../../../../rust/protocol/bindings/SuperlativeKey.ts", import.meta.url),
  "utf8",
)
const keys = Array.from(
  binding.split("export type SuperlativeKey =")[1].matchAll(/"(\w+)"/g),
  ([, key]) => key,
)

it("shows the phone finale without a solutions action when the quiz ID is absent", async () => {
  const i18n = createInstance()
  await i18n.init({ lng: "de", fallbackLng: false, ns: ["game"], resources: { de: { game: de } } })
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <PlayerFinished data={{ subject: "Wintertiere", rank: 2, top: [], studyAllowed: false }} />
    </I18nextProvider>,
  )
  expect(html).toContain("Wintertiere")
  expect(html).toContain("player-finished-new-game")
  expect(html).not.toContain(de.assignments.showReview)
  expect(html).not.toContain("/study")
})

it.each([undefined, 0, 2])("shows the partial-answer tile only for a positive count (%s)", (partial) => {
  const data: CommonStatusDataMap["FINISHED"] = {
    subject: "Quiz",
    rank: 1,
    top: [],
    recap: {
      myRecap: {
        accuracyPct: 25, achievements: [], correct: 1, fastestMs: null, peakStreak: 1, rank: 1, wrong: 1,
        ...(partial === undefined ? {} : { partial }),
      },
    },
  }
  const html = renderToStaticMarkup(<PlayerFinished data={data} />)
  expect(html).toMatch(/>1<\/span><span[^>]*>game:recap.myCard.wrong<\/span>/)
  if (partial) expect(html).toMatch(/>2<\/span><span[^>]*>game:partlyCorrect<\/span>/)
  else expect(html).not.toContain("game:partlyCorrect")
})

it.each(Object.entries({ de, en, es, fr, it: it_, zh }))("names every highlight of the server in %s", async (lng, game) => {
  const i18n = createInstance()
  await i18n.init({ lng, fallbackLng: false, ns: ["game"], resources: { [lng]: { game } } })
  expect(keys.length).toBeGreaterThan(0)

  for (const key of keys) {
    const data = {
      subject: "Quiz",
      rank: 5,
      recap: {
        myRecap: { accuracyPct: 50, achievements: [], correct: 1, fastestMs: 900, peakStreak: 1, rank: 5, wrong: 1 },
        highlight: { key, value: 1 },
      },
    } as unknown as CommonStatusDataMap["FINISHED"]

    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <PlayerFinished data={data} />
      </I18nextProvider>,
    )

    // A missing text renders as the bare key path.
    expect(html, key).not.toContain("recap.highlight.")
    const text = (game.recap.highlight as Record<string, string>)[key]
    expect(text, key).toBeTruthy()
    expect(html, key).toContain(renderToStaticMarkup(<>{text}</>))
  }
})
