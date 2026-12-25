import { createInstance } from "i18next"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import deGame from "../../../locales/de/game.json"
import enGame from "../../../locales/en/game.json"
import esGame from "../../../locales/es/game.json"
import frGame from "../../../locales/fr/game.json"
import itGame from "../../../locales/it/game.json"
import zhGame from "../../../locales/zh/game.json"
import TeamLeaderboard from "./TeamLeaderboard"
import { ConfidenceSelector } from "./answers/ConfidenceSelector"
import MathematikInput from "./answers/MathematikInput"
import { MicroLessonViewer } from "./answers/MicroLessonViewer"
import SentenceBuilderBoard from "./answers/SentenceBuilderBoard"
import { WordCloudDisplay } from "./answers/WordCloudDisplay"
import { PyramidPlayerStatus } from "@razzoozle/web/experiences/pyramid/PyramidPlayerStatus"

const catalogs = {
  de: deGame,
  en: enGame,
  es: esGame,
  fr: frGame,
  it: itGame,
  zh: zhGame,
}

type Lng = keyof typeof catalogs

const fill = (template: string, vars: Record<string, string>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => vars[name] ?? "")

async function renderGame(lng: Lng, node: ReactNode) {
  const i18n = createInstance()
  await i18n.init({
    lng,
    fallbackLng: false,
    ns: ["game"],
    resources: {
      de: { game: deGame },
      en: { game: enGame },
      es: { game: esGame },
      fr: { game: frGame },
      it: { game: itGame },
      zh: { game: zhGame },
    },
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  })
  return renderToStaticMarkup(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>)
}

const standing = (playerCount: number) => [
  { teamId: "red", points: 10, playerCount },
]

describe("Spieltexte aus den Locale-Dateien", () => {
  it("zeigt den Team-Titel und die Pluralform der Spielerzahl", async () => {
    const html = await renderGame(
      "de",
      <TeamLeaderboard standings={standing(4)} />,
    )
    expect(html).toContain(deGame.teams.teamLeaderboard)
    expect(html).not.toContain("returned an object")
    expect(html).toContain(fill(deGame.teamLeaderboard.players_other, { count: "4" }))

    const one = await renderGame(
      "en",
      <TeamLeaderboard standings={standing(1)} />,
    )
    const many = await renderGame(
      "en",
      <TeamLeaderboard standings={standing(4)} />,
    )
    expect(one).toContain(fill(enGame.teamLeaderboard.players_one, { count: "1" }))
    expect(one).not.toContain(fill(enGame.teamLeaderboard.players_other, { count: "1" }))
    expect(many).toContain(fill(enGame.teamLeaderboard.players_other, { count: "4" }))

    for (const lng of ["es", "fr", "it", "zh"] as const) {
      const rendered = await renderGame(
        lng,
        <TeamLeaderboard standings={standing(4)} />,
      )
      expect(rendered).toContain(
        fill(catalogs[lng].teamLeaderboard.players_other, { count: "4" }),
      )
    }
  })

  it("zeigt Confidence, MicroLesson, Satzbau und Mathematik in der gewählten Sprache", async () => {
    for (const lng of ["de", "en", "es", "fr", "it", "zh"] as const) {
      const confidence = await renderGame(
        lng,
        <ConfidenceSelector onChange={() => undefined} />,
      )
      expect(confidence).toContain(catalogs[lng].confidence.prompt)
      expect(confidence).toContain(catalogs[lng].confidence.high)
      expect(confidence).toContain(catalogs[lng].confidence.low)
    }

    const lesson = await renderGame(
      "en",
      <MicroLessonViewer
        slides={[
          { id: "s1", title: "Start", content: "Text", type: "text" },
          { id: "s2", title: "Ende", content: "Mehr", type: "text" },
        ]}
      />,
    )
    expect(lesson).toContain(
      fill(enGame.microLesson.slideCounter, { current: "1", total: "2" }),
    )
    expect(lesson).toContain(enGame.microLesson.next)
    expect(lesson).toContain(
      fill(enGame.microLesson.goToSlide, { index: "1" }),
    )

    const sentence = await renderGame(
      "de",
      <SentenceBuilderBoard
        value={{
          bank: [{ text: "Welt", originalIndex: 1, id: "b" }],
          placed: [{ text: "Hallo", originalIndex: 0, id: "a" }],
        }}
        onChange={() => undefined}
        onSubmit={() => undefined}
        disabled={false}
      />,
    )
    expect(sentence).toContain(
      fill(deGame.sentenceBuilder.removeChunk, { chunk: "Hallo" }),
    )
    expect(sentence).toContain(
      fill(deGame.sentenceBuilder.addChunk, { chunk: "Welt" }),
    )

    const math = await renderGame(
      "es",
      <MathematikInput
        value=""
        onChange={() => undefined}
        onSubmit={() => undefined}
        disabled={false}
      />,
    )
    expect(math).toContain(`aria-label="${esGame.mathematik.inputAria}"`)
  })

  it("zeigt kindgerechte Pyramiden-, Ergebnis-, Umfrage- und Lektionstexte in allen sechs Sprachen", async () => {
    for (const lng of ["de", "en", "es", "fr", "it", "zh"] as const) {
      const pyramidHtml = await renderGame(
        lng,
        <PyramidPlayerStatus
          teamState={{
            teamId: "red",
            name: catalogs[lng].teams.red,
            rank: 1,
            score: 0,
            step: 0,
            delta: 0,
            answeredCount: 0,
            memberCount: 1,
          }}
        />,
      )
      expect(pyramidHtml).toContain(
        fill(catalogs[lng].pyramidPlayerStatus.scoreLabel, { score: "0" }),
      )
      expect(pyramidHtml).toContain(
        fill(catalogs[lng].pyramidPlayerStatus.answeredLabel, {
          answered: "0",
          member: "1",
        }),
      )
      expect(pyramidHtml.replaceAll("&#x27;", "'")).toContain(
        fill(catalogs[lng].pyramidPlayerStatus.answeredAria, {
          answered: "0",
          member: "1",
        }),
      )
      expect(pyramidHtml).not.toContain("Fragen beantwortet")

      expect(catalogs[lng].pollNoVote).toBeTruthy()
      expect(catalogs[lng].microLesson.done).toBeTruthy()
      expect(catalogs[lng].microLesson.notCompleted).toBeTruthy()
      expect(catalogs[lng].finalResults.newGame).toBeTruthy()
    }

    expect(`${deGame.resultTop}${deGame.rank["1"]}`).toBe("Du bist auf dem 1. Platz")
    expect(deGame.pyramid.confidence.submit).not.toContain("sperren")
    expect(deGame.pyramid.confidence.submitted).not.toContain("gesperrt")
  })

  it("nennt gewonnene und verlorene Pyramidenstufen Stufen, nicht Punkte", async () => {
    for (const lng of ["de", "en", "es", "fr", "it", "zh"] as const) {
      const catalog = catalogs[lng].pyramidPlayerStatus
      const one = "stepDelta_one" in catalog ? catalog.stepDelta_one : catalog.stepDelta_other
      for (const [delta, signed, template] of [[-1, "-1", one], [2, "+2", catalog.stepDelta_other]] as const) {
        const html = await renderGame(
          lng,
          <PyramidPlayerStatus
            teamState={{
              teamId: "red", name: "Rot", rank: 1, score: 1400, step: 4, delta,
              answeredCount: 0, memberCount: 1,
            }}
          />,
        )
        const text = fill(template, { delta: signed })
        expect(/role="status"[^>]*>([^<]*)</.exec(html)?.[1]).toContain(text)
        expect(html).not.toContain(fill(catalog.scoreLabel, { score: signed }))
        // Beside the step, before rank and points.
        const pill = html.indexOf(`>${text}</span>`)
        expect(pill).toBeGreaterThan(html.indexOf("pyramid-player-status-step-pill"))
        expect(pill).toBeLessThan(html.indexOf("pyramid-player-status-rank-pill"))
      }
    }
  })

  it("beugt wordCloud.wordAria nach Anzahl in allen sechs Sprachen", async () => {
    const words = [
      { text: "Schnee", count: 1 },
      { text: "Eis", count: 3 },
    ]
    for (const lng of ["de", "en", "es", "fr", "it", "zh"] as const) {
      const html = await renderGame(lng, <WordCloudDisplay words={words} />)
      const catalog = catalogs[lng].wordCloud
      const oneTemplate = "wordAria_one" in catalog ? catalog.wordAria_one : catalog.wordAria_other
      expect(html).toContain(
        `aria-label="${fill(oneTemplate, { text: "Schnee", count: "1" })}"`,
      )
      expect(html).toContain(
        `aria-label="${fill(catalog.wordAria_other, { text: "Eis", count: "3" })}"`,
      )
    }
    const deHtml = await renderGame("de", <WordCloudDisplay words={words} />)
    expect(deHtml).toContain('aria-label="Schnee (1 Nennung)"')
    expect(deHtml).not.toContain("1 Nennungen")
  })
})
