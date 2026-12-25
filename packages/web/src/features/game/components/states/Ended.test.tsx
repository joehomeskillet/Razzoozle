import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { expect, it } from "vitest"

import errors from "@razzoozle/web/locales/de/errors.json"
import game from "@razzoozle/web/locales/de/game.json"
import Ended from "./Ended"

it("shows a child-friendly ending even when the server sends a disconnect message", async () => {
  const i18n = createInstance()
  await i18n.init({ lng: "de", ns: ["game", "errors"], resources: { de: { game, errors } } })

  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <Ended data={{ message: "errors:game.managerDisconnected" }} />
    </I18nextProvider>,
  )

  expect(html).not.toContain("Manager getrennt")
  expect(html).toContain("Du kannst das Gerät weglegen.")
  expect(html).toContain("Die Lehrperson hat das Spiel beendet.")
  expect(html).not.toContain("<button")
})

it("names the other tab and offers to go on in this one", async () => {
  const i18n = createInstance()
  await i18n.init({ lng: "de", ns: ["game", "errors"], resources: { de: { game, errors } } })

  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <Ended data={{ message: "errors:game.openedInOtherTab" }} onResume={() => {}} />
    </I18nextProvider>,
  )

  expect(html).toContain("In einem anderen Tab geöffnet")
  expect(html).toMatch(/<button[^>]*>.*Hier weiterspielen/)
  expect(html).not.toContain("Die Lehrperson hat das Spiel beendet.")
})
