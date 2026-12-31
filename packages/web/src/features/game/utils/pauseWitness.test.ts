import { beforeEach, expect, it } from "vitest"
import { forgetPause, isPauseWitnessed, observePause } from "./pauseWitness"

beforeEach(forgetPause)

it("witnesses a pause that begins in front of the screen, also when told twice", () => {
  observePause(false)
  observePause(true)
  observePause(true)
  expect(isPauseWitnessed()).toBe(true)
})

it("does not witness a pause that is already on after a reload or an outage", () => {
  observePause(true)
  expect(isPauseWitnessed()).toBe(false)
  observePause(false)
  forgetPause()
  observePause(true)
  expect(isPauseWitnessed()).toBe(false)
})
