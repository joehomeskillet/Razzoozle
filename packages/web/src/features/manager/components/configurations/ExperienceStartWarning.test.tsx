import { readFileSync } from "node:fs"
import { join } from "node:path"

import { EVENTS } from "@razzoozle/common/constants"
import i18n from "@razzoozle/web/i18n"
import toast from "react-hot-toast"
import { afterEach, describe, expect, it, vi } from "vitest"

import ExperienceStartWarning, { type StartWarningPayload } from "./ExperienceStartWarning"
import { mount, reply, resetHarness } from "./testHarness"

const showDialog = vi.hoisted(() => vi.fn())

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("./testHarness")).socketContext,
)
vi.mock("react-hot-toast", () => ({ default: vi.fn() }))

// The DOM shim has no portal support. Observe the props passed to Radix.
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: (props: { open: boolean }) => {
    if (props.open) showDialog(props)
    return null
  },
}))

afterEach(resetHarness)

const noticeKeys: Record<StartWarningPayload["reason"], string> = {
  teamSetupIncomplete: "startWarning.teamSetupIncomplete",
  unscoredFiltered: "selectQuizz.experienceMode.skippedQuestions",
  seasonInsufficientQuestions: "startWarning.seasonInsufficientQuestions",
}

it.each(["de", "en", "es", "fr", "it", "zh"])(
  "shows real text for every start warning in %s",
  async (language) => {
    await i18n.changeLanguage(language)
    await i18n.loadNamespaces("manager")
    for (const key of Object.values(noticeKeys)) {
      const text = i18n.getResource(language, "manager", key)
      expect(text, key).toEqual(expect.any(String))
      expect(text.trim(), key).not.toBe("")
      expect(text, key).not.toBe(key)
      expect(text, key).not.toBe(`manager:${key}`)
    }
    const t = i18n.getFixedT(language, "manager")
    await mount(<ExperienceStartWarning gameId="game-1" />)
    expect(showDialog).not.toHaveBeenCalled()

    await reply(EVENTS.MANAGER.START_WARNING, {
      gameId: "game-1",
      reason: "seasonInsufficientQuestions",
      eligibleCount: 1,
    })
    expect(showDialog).not.toHaveBeenCalled()
    expect(toast).toHaveBeenLastCalledWith(t(noticeKeys.seasonInsufficientQuestions))

    await reply(EVENTS.MANAGER.START_WARNING, {
      gameId: "game-1",
      reason: "unscoredFiltered",
      skipped: 3,
      remaining: 1,
    })
    expect(showDialog).not.toHaveBeenCalled()
    expect(toast).toHaveBeenLastCalledWith(t(noticeKeys.unscoredFiltered, { count: 3 }))

    await reply(EVENTS.MANAGER.START_WARNING, {
      gameId: "game-1",
      reason: "teamSetupIncomplete",
      confirmedRequired: true,
    })
    expect(showDialog).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: t("startWarning.title"),
        description: t(noticeKeys.teamSetupIncomplete),
        confirmLabel: t("startWarning.confirmAnyway"),
        confirmVariant: "primary",
      }),
    )
  },
)

describe("skip-hint exact wording (E-12rev)", () => {
  const managerDe = JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../../../../locales/de/manager.json"),
      "utf-8",
    ),
  )

  it("matches the spec wording exactly for N=5", () => {
    const template: string =
      managerDe.selectQuizz.experienceMode.skippedQuestions
    const rendered = template.replace("{{count}}", "5")

    expect(rendered).toBe(
      "5 Fragen können in diesem Modus nicht verwendet werden und werden übersprungen",
    )
  })

  it("matches the spec wording exactly for N=1 (no special singular form)", () => {
    const template: string =
      managerDe.selectQuizz.experienceMode.skippedQuestions
    const rendered = template.replace("{{count}}", "1")

    expect(rendered).toBe(
      "1 Fragen können in diesem Modus nicht verwendet werden und werden übersprungen",
    )
  })

  it("has no i18next plural-suffix variants that could change the wording by count", () => {
    expect(managerDe.selectQuizz.experienceMode).not.toHaveProperty(
      "skippedQuestions_one",
    )
    expect(managerDe.selectQuizz.experienceMode).not.toHaveProperty(
      "skippedQuestions_other",
    )
  })
})
