import { test, expect } from "@playwright/test"

/**
 * WP-FIN-PLAYER E2E Tests: Player Finale Endpoint
 *
 * Flow:
 * 1. Game progresses to game_complete phase
 * 2. Satellite displays FinalResultsProjection from ExperienceTransition
 * 3. terminalView switches between "final_results" and "recap_leaderboard"
 * 4. Player rank is highlighted in standings
 *
 * Status: Spec-Entwurf (WP2-4 not yet merged; integration test pending)
 */

test.describe("PlayerFinalResults — Finale-Ansicht", () => {
  test.beforeEach(async ({ page }) => {
    // Navigate to host dashboard or game room
    // For MVP this test assumes game is already in game_complete phase
    await page.goto("/admin/game/test-game")
  })

  test("displays player rank when terminalView is final_results", async ({
    page,
    context,
  }) => {
    // Setup: Create a test game with known players and scores
    // This assumes WP2-4 have populated FinalResultsProjection on the server

    // Connect as satellite/player view
    const satelliteFrame = await context.newPage()
    await satelliteFrame.goto("/game/test-game")

    // Wait for game_complete phase
    await satelliteFrame.waitForSelector("[data-testid=finale-container]")

    // Verify FinalResultsProjection is rendered
    const finalResultsSection = await satelliteFrame.locator(
      "section:has-text('Final standings')"
    )
    expect(finalResultsSection).toBeVisible()

    // Check personal rank is displayed
    const personalRankText = await satelliteFrame.locator(
      "text=/^Your rank/"
    )
    expect(personalRankText).toBeVisible()

    // Verify player is highlighted in standings
    const playerNameHighlight = await satelliteFrame.locator(
      "[class*='bg-brand-primary'][class*='text-white'] >> text=/^.*/"
    ).first()
    expect(playerNameHighlight).toBeVisible()

    await satelliteFrame.close()
  })

  test("transitions from final_results to recap_leaderboard on host action",
    async ({ page, context }) => {
      // Connect as satellite
      const satelliteFrame = await context.newPage()
      await satelliteFrame.goto("/game/test-game")
      await satelliteFrame.waitForSelector("[data-testid=finale-container]")

      // Verify initial terminalView is final_results
      let finalResultsContent = await satelliteFrame.locator(
        "text=/Final standings/"
      )
      expect(finalResultsContent).toBeVisible()

      // Host triggers showLeaderboard action
      // This sends manager:showLeaderboard event to server
      // Server responds with terminalView: "recap_leaderboard"
      const hostWindow = await context.newPage()
      await hostWindow.goto("/admin/game/test-game/actions")
      await hostWindow.click("button:has-text('Show Leaderboard')")

      // Poll satellite for view change (or use WebSocket mocking)
      // Satellite should now display full recap leaderboard
      await satelliteFrame.waitForTimeout(1000) // Wait for state sync
      const recapLeaderboardContent = await satelliteFrame.locator(
        "text=/Recap Leaderboard|All Rankings/"
      )
      expect(recapLeaderboardContent).toBeVisible({ timeout: 5000 })

      // Final standings should be hidden or replaced
      finalResultsContent = await satelliteFrame.locator(
        "text=/Final standings/"
      )
      expect(finalResultsContent).not.toBeVisible()

      await satelliteFrame.close()
      await hostWindow.close()
    }
  )

  test("respects 44px minimum touch target for player entries", async ({
    page,
    context,
  }) => {
    const satelliteFrame = await context.newPage()
    await satelliteFrame.goto("/game/test-game")
    await satelliteFrame.waitForSelector("[data-testid=finale-container]")

    // Get player row elements
    const playerRows = await satelliteFrame.locator(
      "div.min-h-\\[44px\\]"
    ).all()

    for (const row of playerRows) {
      const boundingBox = await row.boundingBox()
      if (boundingBox) {
        expect(boundingBox.height).toBeGreaterThanOrEqual(44)
      }
    }

    await satelliteFrame.close()
  })

  test("displays top 5 players from displayResults", async ({
    page,
    context,
  }) => {
    const satelliteFrame = await context.newPage()
    await satelliteFrame.goto("/game/test-game")
    await satelliteFrame.waitForSelector("[data-testid=finale-container]")

    // Count visible player entries (should be ≤ 5)
    const playerEntries = await satelliteFrame.locator(
      "div.flex.items-center.gap-3.rounded-lg.px-3.py-2"
    ).all()

    expect(playerEntries.length).toBeLessThanOrEqual(5)

    // Verify rank badges exist (#1, #2, etc.)
    for (let i = 1; i <= Math.min(playerEntries.length, 5); i++) {
      const rankBadge = await satelliteFrame.locator(`text=/#${i}/`).first()
      expect(rankBadge).toBeVisible()
    }

    await satelliteFrame.close()
  })

  test("uses token utilities for colors (no hex or arbitrary classes)",
    async ({ page, context }) => {
      const satelliteFrame = await context.newPage()
      await satelliteFrame.goto("/game/test-game")
      await satelliteFrame.waitForSelector("[data-testid=finale-container]")

      // Check class names contain token utilities
      const brandPrimarySection = await satelliteFrame.locator(
        "[class*='bg-brand-primary']"
      ).first()
      const classList = await brandPrimarySection.getAttribute("class")
      expect(classList).toContain("bg-brand-primary")

      // Verify no hardcoded hex colors (#RRGGBB)
      const allElements = await satelliteFrame.locator("div").all()
      for (const elem of allElements.slice(0, 50)) {
        // Sample check (full check would be slow)
        const style = await elem.getAttribute("style")
        if (style) {
          expect(style).not.toMatch(/#[0-9a-f]{3,6}/i)
        }
      }

      await satelliteFrame.close()
    }
  )

  test("applies i18n translations correctly for all locales", async ({
    page,
    context,
  }) => {
    const locales = ["en", "de", "fr", "it", "es", "zh"]
    const expectedKeys: Record<string, string> = {
      en: "Your rank",
      de: "Deine Platzierung",
      fr: "Votre rang",
      it: "Tuo rank",
      es: "Tu rango",
      zh: "你的排名",
    }

    for (const locale of locales) {
      const satelliteFrame = await context.newPage()
      await satelliteFrame.goto(`/game/test-game?lang=${locale}`)
      await satelliteFrame.waitForSelector("[data-testid=finale-container]")

      // Check for translated rank label
      const rankLabel = await satelliteFrame.locator(
        `text=/${expectedKeys[locale]}/`
      )
      expect(rankLabel).toBeVisible({
        timeout: 5000,
      })

      await satelliteFrame.close()
    }
  })

  // BLOCKED: WP2-4 not yet merged, server not yet populating FinalResultsProjection
  test.skip(
    "is blocked until WP2-4 server implementation is merged",
    async ({ page }) => {
      // This test will be enabled once:
      // - WP2: Server populates results_projection in ExperienceTransition
      // - WP3: Presenter-Shell routes terminalView changes
      // - WP4: All three game modes (Classic, FlowerBattle, PyramidClimb) produce correct projections
      // See docs/design/finale-wire-contract.md for details
    }
  )
})
