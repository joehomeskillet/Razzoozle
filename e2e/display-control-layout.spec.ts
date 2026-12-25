import { expect, test } from "@playwright/test"

test.use({ locale: "de-CH", serviceWorkers: "block" })

for (const viewport of [
  { width: 667, height: 310 },
  { width: 667, height: 375 },
  { width: 1366, height: 768 },
]) {
  test(`the host can reach both pairing actions at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await page.route("**/api/**", (route) => route.fulfill({ status: 404 }))
    await page.routeWebSocket(/\/(?:socket\.io\/?|ws)\?/, (socket) => {
      const send = (event: string, data: unknown) =>
        socket.send(`42${JSON.stringify([event, data])}`)
      socket.onMessage((message) => {
        if (typeof message !== "string") return
        if (message.startsWith("40")) {
          socket.send('40{"sid":"display-layout"}')
        } else if (message.startsWith('42["manager:reconnect"')) {
          send("manager:successReconnect", {
            gameId: "display-layout",
            currentQuestion: { current: 1, total: 5 },
            status: {
              name: "SHOW_ROOM",
              data: { inviteCode: "123456", text: "game:waitingForPlayers" },
            },
            players: [],
          })
        } else if (message === '42["manager:listGames"]') {
          send("manager:gamesData", [
            { gameId: "display-layout", inviteCode: "123456" },
          ])
        }
      })
      socket.send(
        '0{"sid":"layout-engine","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
      )
    })
    await page.goto("/party/manager/display-layout")

    await page.getByRole("button", { name: "Anzeige", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Anzeige", exact: true })
    await expect(dialog).toBeInViewport({ ratio: 0.99 })
    await dialog.getByRole("textbox", { name: "Kopplungscode" }).fill("ABC123")
    for (const label of ["Koppeln", "Auf diesem Gerät öffnen"]) {
      const action = dialog.getByRole("button", { name: label, exact: true })
      await action.scrollIntoViewIfNeeded()
      await expect(action).toBeInViewport({ ratio: 0.99 })
      await action.click({ trial: true })
    }
  })
}
