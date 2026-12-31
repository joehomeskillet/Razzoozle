import { createInstance } from "i18next"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import de from "../../../../locales/de/game.json"
import { ChoiceTiles } from "../answers/ChoiceTiles"
import { MultiTiles } from "../answers/MultiTiles"
import type { PhoneAnswerProps, PhoneQuestion } from "../answers/types"
import { PhoneHead } from "../PhoneHead"
import { AnswerBoard, PhoneQuestionBoard } from "../PhoneQuestionBoard"

const question: PhoneQuestion = { question: "Welcher See ist das?", type: "choice", answers: ["Thunersee", "Walensee"] }
const clock = { seconds: 11, total: 20, endsAt: 0 }
const progress = { current: 9, total: 24 }

const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, resources: { de: { game: de } } })

type Props = Partial<ComponentProps<typeof PhoneQuestionBoard>>
const markup = ({ children, clock: timer = clock, progress, ...props }: Props = {}) => {
  const field: PhoneAnswerProps = {
    question: props.question ?? question, value: null, onChange: () => {}, onSubmit: () => {}, locked: false, prefix: "",
  }
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <PhoneHead clock={timer} sound={false} />
      <PhoneQuestionBoard question={question} clock={null} progress={timer ? undefined : progress} {...props}>{children ?? <ChoiceTiles {...field} />}</PhoneQuestionBoard>
    </I18nextProvider>,
  )
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()

beforeEach(() => { vi.stubGlobal("window", { innerHeight: 844 }) })
afterEach(() => vi.unstubAllGlobals())

it("head_without_clock", () => {
  const untimed = markup({ clock: null, progress })
  expect(untimed).not.toContain('role="timer"')
  expect(text(untimed)).toContain("9 von 24 haben geantwortet")
  expect(untimed).toMatch(/phone-score[^>]*>9 von 24</)
  expect(text(markup({ clock: null, progress: { current: 1, total: 24 } }))).toContain("1 von 24 hat geantwortet")
  expect(text(markup({ clock: null }))).not.toMatch(/geantwortet|undefined|von/)

  const timed = markup({ progress })
  expect(timed.match(/role="timer"/g)).toHaveLength(1)
  expect(timed).toMatch(/aria-label="Noch\s11\sSekunden"/)
  expect(text(timed)).not.toContain("geantwortet")
})

it("small_boards_say_how_many_answered_too", () => {
  const image = { ...question, media: { type: "image", url: "/see.webp" } } as PhoneQuestion
  expect(text(markup({ question: image, clock: null, progress }))).toContain("9 von 24 haben geantwortet")
  expect(markup({ question: image, progress }).match(/role="timer"/g)).toHaveLength(1)
})

it("question_stands_before_picture_and_answers", () => {
  const html = markup({
    question: { ...question, media: { type: "image", url: "/see.webp" } } as PhoneQuestion,
    band: "yellow", extra: <button type="button">Überspringen</button>,
  })
  const order = ["Team Biber", "Welcher See", 'src="/see.webp"', "Thunersee", "Überspringen"].map(part => html.indexOf(part))
  expect(order).not.toContain(-1)
  expect(order).toEqual([...order].sort((a, b) => a - b))
  expect(html).toMatch(/<h1[^>]*data-testid="question-text"/)
})

it("title_stands_in_for_the_question", () => {
  const review = <AnswerBoard title={<span tabIndex={-1}>Stimmt alles?</span>} below={<p>Jura</p>} />
  const lengthy = { ...question, question: "Welcher Hauptort gehört zum Kanton? ".repeat(5) }
  const html = markup({ question: lengthy, children: review })
  expect(html.match(/<h1/g)).toHaveLength(1)
  expect(html).toMatch(/<h1[^>]*><span tabindex="-1">Stimmt alles\?</)
  expect(html).not.toMatch(/Hauptort|question-text/)
  // The letters follow the title, not the length of the question behind it.
  expect(html).toMatch(/<h1[^>]*class="[^"]*phone-question/)
  expect(html.match(/role="timer"/g)).toHaveLength(1)

  // The picture belongs to the question.
  const map = { ...question, media: { type: "image", url: "/karte.webp" } } as PhoneQuestion
  expect(markup({ question: map, children: <AnswerBoard below={<p>Jura</p>} /> })).toContain("/karte.webp")
  expect(markup({ question: map, children: review })).not.toContain("/karte.webp")

  // Without a question around it the field shows its own parts only.
  const alone = renderToStaticMarkup(review)
  expect(text(alone)).toBe("Stimmt alles? Jura")
  expect(alone).not.toContain('role="timer"')
})

it("the_pin_map_shows_its_own_picture", () => {
  const pin = { ...question, type: "drop-pin", media: { type: "image", url: "/karte.webp" } } as PhoneQuestion
  expect(markup({ question: pin })).not.toContain("/karte.webp")
})

it("extra_and_submit_share_the_bar", () => {
  const field: PhoneAnswerProps = { question, value: [1], onChange: () => {}, onSubmit: () => {}, locked: false, prefix: "" }
  const html = markup({ extra: <span>Du hast 1 Joker</span>, children: <MultiTiles {...field} /> })
  const bar = html.slice(html.indexOf("data-phone-bar"))
  expect(html.match(/data-phone-bar/g)).toHaveLength(1)
  expect(text(bar)).toMatch(/Du hast 1 Joker 1 gewählt Abgeben$/)
})
