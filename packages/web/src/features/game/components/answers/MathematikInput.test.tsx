import {
  byLabel,
  cleanup,
  click,
  dispatchAt,
  find,
  findAll,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useState } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { GameAudienceContext } from "../../audience"
import MathematikInput from "./MathematikInput"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

beforeEach(setupDom)
afterEach(cleanup)

const Field = ({ start, disabled }: { start: string; disabled?: boolean }) => {
  const [value, setValue] = useState(start)
  return (
    <MathematikInput value={value} onChange={setValue} onSubmit={() => {}} disabled={disabled ?? false} testIdPrefix="" />
  )
}
const value = () => find((p) => p["data-testid"] === "mathematik-input").value
const sign = () => byLabel("game:mathematik.toggleSign")
const submit = () => find((p) => p["data-testid"] === "mathematik-submit")

// The number pad of an iPhone has no minus key.
it("switches the sign of the number with a button", () => {
  render(<Field start="4" />)
  click(sign())
  expect(value()).toBe("-4")
  click(sign())
  expect(value()).toBe("4")
})

it("starts a negative number, but does not send a lone minus", () => {
  render(<Field start="" />)
  click(sign())
  expect(value()).toBe("-")
  expect(submit().disabled).toBe(true)
  const onSubmit = vi.fn()
  render(<MathematikInput value="-" onChange={() => {}} onSubmit={onSubmit} disabled={false} testIdPrefix="" />)
  dispatchAt((p) => p["data-testid"] === "mathematik-input", "keydown", { key: "Enter" })
  expect(onSubmit).not.toHaveBeenCalled()
})

it("is locked with the field, and absent on the beamer", () => {
  render(<Field start="4" disabled />)
  expect(sign().disabled).toBe(true)
  render(
    <GameAudienceContext value="display"><Field start="4" /></GameAudienceContext>,
  )
  expect(findAll((p) => p["aria-label"] === "game:mathematik.toggleSign")).toEqual([])
})

it("reserves Enter for the input method until composition is finished", () => {
  const onSubmit = vi.fn()
  render(<MathematikInput value="4" onChange={() => {}} onSubmit={onSubmit} disabled={false} />)
  const press = (extra: object = {}) => dispatchAt(
    (p) => p["data-testid"] === "mathematik-input", "keydown", { key: "Enter", ...extra },
  )
  press({ nativeEvent: { isComposing: true } })
  press({ keyCode: 229 })
  expect(onSubmit).not.toHaveBeenCalled()
  press()
  expect(onSubmit).toHaveBeenCalledOnce()
})
