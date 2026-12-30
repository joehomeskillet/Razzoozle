import { expect, it, vi } from "vitest"
import i18n, { loadRouteTranslations } from "./i18n"
import frJoin from "./locales/fr/join.json"

it("keeps route translations out of startup and loads them before navigation", async () => {
  await i18n.changeLanguage("en")
  await loadRouteTranslations("/")
  expect(i18n.t("common:loading")).not.toBe("loading")
  expect(Object.keys(i18n.getDataByLanguage("en") ?? {}).sort()).toEqual([
    "common", "join", "submit",
  ])
  await i18n.changeLanguage("fr")
  expect(i18n.t("join:join.prompt")).toBe(frJoin.join.prompt)
  expect(i18n.t("errors:game.notFound")).toBe(frJoin.game.notFound)
  expect(i18n.t("game:usernameRequired")).toBe(frJoin.usernameRequired)
  expect(i18n.hasResourceBundle("fr", "game")).toBe(false)
  expect(i18n.hasResourceBundle("fr", "errors")).toBe(false)

  await loadRouteTranslations("/party/test-game")
  await vi.waitFor(() => {
    expect(i18n.hasResourceBundle("fr", "game")).toBe(true)
    expect(i18n.hasResourceBundle("fr", "errors")).toBe(true)
    expect(i18n.t("quizz:multipleSelect.selectHint")).not.toBe("multipleSelect.selectHint")
  })
  expect(i18n.hasResourceBundle("en", "manager")).toBe(false)
  expect(i18n.hasResourceBundle("en", "experience_hud")).toBe(false)

  await loadRouteTranslations("/display")
  expect(i18n.hasResourceBundle("en", "display")).toBe(true)
  expect(i18n.hasResourceBundle("en", "manager")).toBe(false)
  expect(i18n.hasResourceBundle("en", "experience_hud")).toBe(false)

  await i18n.changeLanguage("de")
  await loadRouteTranslations("/party/manager/test-game")
  expect(i18n.t("experience_hud:display.pyramidScene")).not.toBe("display.pyramidScene")
  expect(i18n.hasResourceBundle("de", "experience_hud")).toBe(true)
  expect(i18n.hasResourceBundle("en", "experience_hud")).toBe(true)

  await loadRouteTranslations("/manager/config/results")
  for (const namespace of ["manager", "quizz", "display", "results"]) {
    expect(i18n.hasResourceBundle("de", namespace)).toBe(true)
  }
})
