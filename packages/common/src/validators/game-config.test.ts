import { gameConfigValidator } from "@razzoozle/common/validators/game-config"
import { expect, it } from "vitest"

it("loads a stored config that still has the removed clockSync setting", () => {
  const { lowLatencyMode } = gameConfigValidator.parse({
    lowLatencyMode: { enabled: true, clockSync: false, answerAck: false },
  })

  expect(lowLatencyMode).toEqual({
    enabled: true,
    preloadNextQuestion: true,
    answerAck: false,
    scoreboardBroadcastThrottleMs: 100,
    maxLatencyCompensationMs: 150,
  })
})
