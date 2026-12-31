// Contrast and type size of every view in fixtures/ansichten.ts, in the real app
// without a server: the socket is replaced, the state comes from the list. Each view
// is measured twice, as built and as Chrome 100 paints it, without color-mix(). A view
// that does not show its content is «nicht gemessen», which fails the run. The
// timed question tests below also set a minimum contrast for the bar fill.
//
//   pnpm contrast                          all inventory views, reports only
//   CONTRAST_VIEWS=44,69 pnpm contrast     some lines of the inventory (69 = 69a to 69c)
//   CONTRAST_STRICT=1 pnpm contrast        findings fail the run
//
// The findings are in packages/web/test-results/contrast/contrast.{json,txt}.
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { expect, test, type Browser } from "@playwright/test"
import tokens from "../../../../../design.tokens.json" with { type: "json" }
import deGame from "../../locales/de/game.json" with { type: "json" }
import { ANSICHTEN, AUSNAHMEN, NICHT_DARSTELLBAR, type Ansicht } from "./fixtures/ansichten"
import { app, buildApp, COLOR_MIX, open, SIZES } from "./fixtures/app"
import { freeze, measure, measureTimeBar, preparePage, takeFallbacks, type Finding, type Measurement, type TimeBarContrast } from "./fixtures/kontrast"

const PASSES = ["modern", "chrome100"] as const
type Pass = (typeof PASSES)[number]
type Result = Record<Pass, Measurement & { timeBar?: TimeBarContrast }>

// A trace of a hundred pages with the whole app in each would not fit into memory.
test.use({ trace: "off", screenshot: "off" })

test.beforeAll(async () => {
  test.setTimeout(300_000)
  await buildApp()
})

async function measureView(browser: Browser, view: Ansicht, css?: string): Promise<Result> {
  const settings = { locale: "de-CH", reducedMotion: "no-preference" } as const
  const context = await browser.newContext(settings)
  try {
    const page = await context.newPage()
    await open(page, view, css)
    await freeze(page)
    if (!await page.locator(view.shows).first().isVisible()) throw new Error(`${view.shows} was gone before the measurement`)
    const result = {} as Result
    for (const pass of PASSES) {
      if (pass === "chrome100") await takeFallbacks(page)
      const branch = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--contrast-pass").trim())
      if (branch !== pass) throw new Error(`@supports steht auf «${branch}» statt «${pass}»`)
      result[pass] = await measure(page, view.audience !== "player" && view.stage !== false, view.audience === "presenter" ? AUSNAHMEN : [])
      const { texts } = result[pass]
      if (!texts.length) throw new Error("kein Text auf dem Bild")
      const missing = view.content.filter((expected) => !texts.some((text) => text.includes(expected.replace(/\s+/g, " "))))
      if (missing.length) throw new Error(`fehlt auf dem Bild: ${missing.join(", ")}`)
      if (!view.timeBar) continue
      result[pass].timeBar = await measureTimeBar(page)
      if (!result[pass].timeBar) throw new Error("kein Zeitbalken auf dem Bild")
    }
    const dir = process.env.STAGE_SHOTS_DIR
    if (dir && !css) {
      await page.screenshot({ path: join(dir, `contrast-${view.id}.png`) })
      if (view.audience !== "player") {
        const other = view.audience === "display" ? SIZES.presenter : SIZES.display
        // Resizing a frozen WebGL canvas clears it until the next frame.
        // A fresh context also keeps a fixture's clock from carrying over.
        await page.close()
        const alternateContext = await browser.newContext(settings)
        try {
          const alternate = await alternateContext.newPage()
          await open(alternate, view, "", other)
          await freeze(alternate)
          await takeFallbacks(alternate)
          await alternate.screenshot({ path: join(dir, `contrast-${view.id}-${other.width}.png`) })
        } finally {
          await alternateContext.close()
        }
      }
    }
    return result
  } finally {
    await context.close()
  }
}

const line = ({ kind, text, value }: Finding) => `${text} ${kind === "contrast" ? `${value.toFixed(1)}:1` : `${Math.round(value)}px`}`

test("PIN und Zähler bleiben lesbar, wenn die Szene dunkel ist", async ({ browser }) => {
  const view = ANSICHTEN.find(({ id }) => id === "3")!
  const result = await measureView(browser, {
    ...view,
    act: async (page) => {
      // The white field in the middle keeps its own ink, whatever the scene around it says.
      await page.getByTestId("join-field").evaluate((field) => {
        field.parentElement!.style.color = "var(--scene-fg)"
      })
    },
  }, `
    :root { --scene-bg: #142239; --scene-fg: #ffffff; }
    [style*="--game-fg"] { --game-fg: var(--scene-fg) !important; }
  `)
  for (const pass of PASSES) {
    const { findings, texts } = result[pass]
    const cardText = /450|Spiel-PIN|Verbundene Spieler/
    expect(texts.filter((text) => cardText.test(text)).length).toBeGreaterThanOrEqual(3)
    expect(findings.filter(({ kind, text }) => kind === "contrast" && cardText.test(text))).toEqual([])
  }
})

test("Antwortkacheln und Teamwahl am Handy behalten beim Überfahren ihr Aussehen", async ({ browser }) => {
  test.setTimeout(60_000)
  const question = ANSICHTEN.find(({ id }) => id === "16")!
  const answer = '[data-testid="answer-btn-0"]'
  const team = '[role="group"] > button[aria-pressed="false"]'
  for (const hasTouch of [false, true]) {
    const context = await browser.newContext({ locale: "de-CH", hasTouch })
    try {
      const page = await context.newPage()
      for (const { view, selector } of [
        { view: { ...question, audience: "player", shows: answer }, selector: answer },
        {
          view: { id: "teamwahl", name: "Teamwahl", audience: "player", status: "WAIT",
            data: { text: "game:waitingForPlayers", teamMode: true }, shows: team, content: [] },
          selector: team,
        },
      ] satisfies { view: Ansicht; selector: string }[]) {
        await open(page, view)
        const button = page.locator(selector).first()
        const paint = () => button.evaluate((element) => {
          const { backgroundColor, boxShadow, outlineStyle, transform } = getComputedStyle(element)
          return [backgroundColor, boxShadow, outlineStyle, transform]
        })
        const before = await paint()
        await button.hover()
        expect(await paint(), view.name).toEqual(before)
        const dir = process.env.STAGE_SHOTS_DIR
        if (dir && hasTouch) await page.screenshot({ path: join(dir, `handy-${view.id}-390.png`) })
      }
    } finally {
      await context.close()
    }
  }
})

/** 69a and 69b are both line 69. */
const inventoryLine = ({ id }: Ansicht) => String(parseInt(id, 10))

test("every line of the inventory has a view or a reason", () => {
  const lines = new Set([...ANSICHTEN.map(inventoryLine), ...Object.keys(NICHT_DARSTELLBAR)])
  expect([...lines].map(Number).sort((a, b) => a - b)).toEqual([...Array.from({ length: 83 }, (_, i) => i + 1), 85])
  expect(new Set(ANSICHTEN.map(({ id }) => id)).size).toBe(ANSICHTEN.length)
})

test("das Inventar misst die klassischen Spieloptionen", async ({ browser }) => {
  const view = ANSICHTEN.find(({ id }) => id === "85")
  expect(view, "Spieloptionen fehlen im Inventar").toBeDefined()
  const result = await measureView(browser, view!)
  for (const pass of PASSES) {
    expect(result[pass].texts, pass).toContain("Zwischenrangliste")
    expect(result[pass].findings, pass).toEqual([])
  }
})

test("Ansicht 78 bleibt bei laufender Bewegung in beiden Durchgängen lesbar", async ({ browser }) => {
  const view = ANSICHTEN.find(({ id }) => id === "78")!
  for (const settle of [500, 2000]) {
    const result = await measureView(browser, { ...view, settle })
    for (const pass of PASSES) {
      expect(result[pass].findings, `${pass}, ${settle} ms`).toEqual([])
    }
  }
})

test("der QR-Knopf darf klein sein, sein Kontrast und die PIN bleiben Pflicht", async ({ browser }) => {
  const view = ANSICHTEN.find(({ id }) => id === "1")!
  const result = await measureView(browser, view, `
    [data-testid="join-qr"] > span { color: var(--surface); }
    [data-testid="game-pin"] { font-size: 20px !important; }
  `)
  for (const pass of PASSES) {
    const { findings } = result[pass]
    expect(findings.filter(({ where }) => where.startsWith("join-qr ")).map(({ kind }) => kind), pass).toEqual(["contrast"])
    expect(findings.some(({ kind, where }) => kind === "size" && where.startsWith("game-pin ")), pass).toBe(true)
  }
})

test("the measurement finds what cannot be read and nothing else", async ({ page }) => {
  await page.setViewportSize(SIZES.presenter)
  await page.addInitScript(preparePage)
  await page.goto("about:blank")
  await page.setContent(`<style>
    body { margin: 0; background: #fff; color: #000; font: 40px sans-serif }
    p { margin: 0; width: max-content }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%) }
  </style>
  <p>gut lesbar</p>
  <p style="color:#777">knapp zu hell</p>
  <p style="opacity:.4">verblasst</p>
  <p style="color:#fff">weiss auf weiss</p>
  <p style="background:linear-gradient(90deg,#fff 70%,#000 70%)">halb auf Schwarz</p>
  <p style="background:linear-gradient(90deg,#fff 98%,#000 98%)">nur der Rand schwarz</p>
  <!-- Full-block glyphs span all 200 pixels, so exactly the first 20 columns fail. -->
  <svg width="200" height="42" style="background:linear-gradient(90deg,black 10%,white 10%)">
    <text y="34" textLength="200" lengthAdjust="spacingAndGlyphs">██████████</text>
  </svg>
  <p style="font-size:20px">zu klein</p>
  <p style="font-size:20px;transform:scale(1.5);transform-origin:0 0">klein, aber vergrössert</p>
  <div data-testid="presenter-toolbar" style="font-size:16px;margin-top:20px">Leiste</div>
  <p class="sr-only" style="color:#fff">nur für Vorleseprogramme</p>
  <p style="font-size:30px;color:#fff">🎉</p>
  <input placeholder="blasser Hinweis" style="font-size:30px;width:400px">
  <svg width="400" height="50"><text y="40" fill="#eee">blass gezeichnet</text></svg>
  <div style="position:relative"><p style="color:#fff">unter einem Schleier</p><i style="position:absolute;inset:0;background:#0006;pointer-events:none"></i></div>
  <div style="position:relative"><p style="color:#eee">unter leerer Ebene</p><i style="position:absolute;inset:0;pointer-events:none"></i></div>
  <div style="position:relative;height:60px">
    <div style="overflow:hidden;height:8px"><p style="position:absolute;top:12px">sichtbar hinter dem Scrollrand</p></div>
  </div>`)
  await page.addStyleTag({ content: "::placeholder { color: #bbb; opacity: 1 }" })
  await freeze(page)
  const { findings, texts } = await measure(page, true)
  expect(texts).toContain("sichtbar hinter dem Scrollrand")
  expect(findings.map(({ kind, text }) => `${kind}: ${text}`).sort()).toEqual([
    "contrast: blass gezeichnet",
    "contrast: blasser Hinweis",
    "contrast: halb auf Schwarz",
    "contrast: knapp zu hell",
    "contrast: unter leerer Ebene",
    "contrast: verblasst",
    "contrast: weiss auf weiss",
    "contrast: ██████████",
    "size: zu klein",
  ])
  const value = (text: string) => findings.find((finding) => finding.text === text)!.value
  expect(value("weiss auf weiss")).toBe(1)
  expect(value("knapp zu hell")).toBeCloseTo(4.48, 1)
  expect(value("██████████")).toBe(1)
  expect(value("zu klein")).toBe(20)
  // On a phone or a page at arm's length only the contrast counts.
  expect((await measure(page, false)).findings.filter(({ kind }) => kind === "size")).toEqual([])
})

test("the second pass turns both branches of @supports", async ({ page }) => {
  await page.addInitScript(preparePage)
  await page.goto("about:blank")
  await page.setContent(`<style>
    p { margin: 0; font: 40px sans-serif; color: #000; background: #fff }
    @supports ${COLOR_MIX} { .neu { color: #fff } }
    @supports not ${COLOR_MIX} { .alt { color: #fff } }
    @media screen { @supports not ${COLOR_MIX} { .innen { color: #fff } } }
    @supports (height: 1px) { .fremd { color: #fff } }
  </style><p class="neu">neu</p><p class="alt">alt</p><p class="innen">innen</p><p class="fremd">fremd</p>`)
  await freeze(page)
  const found = async () => (await measure(page, true)).findings.map(({ text }) => text)
  expect(await found()).toEqual(["neu", "fremd"])
  await takeFallbacks(page)
  expect(await found()).toEqual(["alt", "innen", "fremd"])
})

test("the app shows its own fallback values in the second pass", async ({ page }) => {
  await page.goto("about:blank")
  await page.setContent('<p class="text-field-ink/70">Ersatz</p>')
  await page.addStyleTag({ content: app.css })
  await page.addStyleTag({ content: `
    p { background: color-mix(in srgb, black, white) }
    @supports not ${COLOR_MIX} { @media screen { p { background: silver } } }
  ` })
  // The tokens index.css sets for browsers without color-mix().
  const block = await page.evaluate(() => {
    const isBlock = (rule: CSSRule): rule is CSSSupportsRule =>
      rule instanceof CSSSupportsRule && /^not .*color-mix\(/.test(rule.conditionText)
    return [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).filter(isBlock)
      .flatMap((rule) => [...rule.cssRules]).filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.selectorText === ":root")
      .flatMap(({ style }) => [...style].filter((name) => name.startsWith("--")).map((name) => [name, style.getPropertyValue(name).trim()] as const))
  })
  expect(block.length).toBeGreaterThan(5)
  const read = () => page.evaluate((names) => {
    const root = getComputedStyle(document.documentElement)
    const text = getComputedStyle(document.querySelector("p")!)
    return {
      text: text.color,
      background: text.backgroundColor,
      field: getComputedStyle(document.body).backgroundColor,
      fieldImage: getComputedStyle(document.body).backgroundImage,
      tokens: names.map((name) => root.getPropertyValue(name).trim()),
    }
  }, block.map(([name]) => name))
  const before = await read()
  // Inspect the original conditions so a replacement must apply in the old-browser pass.
  expect(await page.evaluate(() => {
    const mixed = new Set<string>()
    const replacements = new Set<string>()
    const visit = (rules: CSSRuleList, fallback = false) => {
      for (const rule of rules) {
        if (rule instanceof CSSSupportsRule) {
          const colorMix = rule.conditionText.includes("color-mix(")
          if (colorMix ? rule.conditionText.startsWith("not ") : CSS.supports(rule.conditionText)) {
            visit(rule.cssRules, fallback || colorMix)
          }
          continue
        }
        if (rule instanceof CSSMediaRule && !matchMedia(rule.conditionText).matches) continue
        if (rule instanceof CSSStyleRule) {
          // CSSOM can list only longhands and leave their values empty when a shorthand has var().
          for (const name of new Set([...rule.style, "background"])) {
            const value = rule.style.getPropertyValue(name)
            const declaration = `${rule.selectorText} { ${name} }`
            if (value.includes("color-mix(")) mixed.add(declaration)
            else if (value && fallback) replacements.add(declaration)
          }
        }
        if ("cssRules" in rule) visit(rule.cssRules as CSSRuleList, fallback)
      }
    }
    for (const sheet of document.styleSheets) visit(sheet.cssRules)
    return [...mixed].filter((declaration) => !replacements.has(declaration))
  })).toEqual([])
  await takeFallbacks(page)
  const after = await read()
  // Values that point to other tokens arrive resolved.
  const fixed = block.map(([, value], i) => [value, before.tokens[i]!, after.tokens[i]!] as const).filter(([value]) => !value.includes("var("))
  expect(fixed.map(([, , now]) => now)).toEqual(fixed.map(([value]) => value))
  expect(fixed.filter(([, then, now]) => then !== now).length).toBeGreaterThan(5)
  expect(after.text).not.toBe(before.text)
  expect(after.background).toBe("rgb(192, 192, 192)")
  expect(after.background).not.toBe(before.background)
  expect(after.field).toBe(before.field)
  expect(after.fieldImage).toBe("none")
})

// A grey that cannot be read on any ground of the plan, once per ink of the stage.
for (const { ink, id, text, css } of [
  { ink: "--color-field-ink", id: "2", text: "Spiel-PIN:", css: ":root { --color-field-ink: #888888 !important }" },
  { ink: "--game-fg", id: "16", text: "Frage 2 von 6", css: '[style*="--game-fg"] { --game-fg: #888888 !important }' },
  // The question of the stage board is written like the phone, in the ink of the scene.
  { ink: "--scene-fg", id: "16", text: "Wie heisst die Bundesstadt der Schweiz?", css: ":root { --scene-fg: #888888 !important }" },
  { ink: "--scene-fg", id: "76", text: "Warten auf den Spielstart …", css: ":root { --scene-fg: #888888 !important }" },
]) {
  test(`text in ${ink} on view ${id} is reported once it turns grey`, async ({ browser }) => {
    const view = ANSICHTEN.find((candidate) => candidate.id === id)!
    const grey = (result: Result, pass: Pass) =>
      result[pass].findings.filter(({ kind, color }) => kind === "contrast" && color === "#888888").map((finding) => finding.text)
    const [now, turned] = [await measureView(browser, view), await measureView(browser, view, css)]
    for (const pass of PASSES) {
      expect(grey(now, pass), pass).toEqual([])
      expect(grey(turned, pass), pass).toContain(text)
    }
  })
}

test("the time bar is measured along its track, full or nearly run out", async ({ browser }) => {
  const page = await browser.newPage({ viewport: SIZES.presenter })
  const sample = "https://contrast.invalid/time-bar-sample"
  await page.route(sample, route => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }))
  await page.goto(sample)
  const measured = async (ground: string, track: string, fill: string) => {
    await page.setContent(`<!doctype html><body style="min-height:100vh;background:${ground}">
      <div data-testid="time-bar-track" style="width:120px;height:8px;background:${track}">
        <div data-testid="time-bar-fill" style="height:100%;transform-origin:left;transform:scaleX(.05);background:${fill}"></div>
      </div><p>Time bar sample</p>`)
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    return (await measureTimeBar(page))!
  }
  expect((await measured("#CFE7F0", "#9AB3BE", "#000000")).track).toBeCloseTo(1.71, 1)
  const { track, fill, colors } = await measured("#ffffff", "#767676", "#000000")
  expect([track, fill]).toEqual([expect.closeTo(4.54, 1), expect.closeTo(4.62, 1)])
  expect(colors).toEqual({ ground: "#ffffff", track: "#767676", fill: "#000000" })
  expect((await measured("#ffffff", "#ffffff38", "#000000")).track).toBe(1)
  await page.close()
})

test("the time bar of the app is measured, also shortly before the end", async ({ browser }) => {
  const question = ANSICHTEN.find(({ id }) => id === "16")!
  const [full, late, custom] = await Promise.all([
    measureView(browser, question),
    measureView(browser, ANSICHTEN.find(({ id }) => id === "16b")!),
    measureView(browser, question, ":root { --color-primary: #595959 !important }"),
  ])
  for (const pass of PASSES) {
    expect(full[pass].timeBar!.fill, `16 (${pass})`).toBeGreaterThanOrEqual(3)
    expect(late[pass].timeBar!.fill, `16b (${pass})`).toBeGreaterThanOrEqual(3)
    expect(custom[pass].timeBar!.fill, `custom primary (${pass})`).toBeGreaterThanOrEqual(3)
    expect(late[pass].timeBar!.colors.fill, pass).not.toBe(full[pass].timeBar!.colors.fill)
    expect(late[pass].timeBar!.colors.track, pass).toBe(full[pass].timeBar!.colors.track)
  }
})

test("the world pause board covers the countdown and keeps the resume action readable", async ({ browser }) => {
  const pause = ANSICHTEN.find(({ id }) => id === "67")!
  const result = await measureView(browser, pause)
  for (const pass of PASSES) {
    expect(result[pass].texts).not.toContain("60 s")
    expect(result[pass].findings.filter(({ kind, text }) => kind === "contrast" && pause.content.includes(text)), pass).toEqual([])
  }
})

test("the auto-mode label stays readable while a world loads", async ({ browser }) => {
  const loading = ANSICHTEN.find(({ id }) => id === "58")!
  const result = await measureView(browser, loading)
  for (const pass of PASSES) {
    expect(result[pass].texts, pass).toContain(deGame.controls.autoMode)
    expect(result[pass].findings.filter(({ text }) => text === deGame.controls.autoMode), pass).toEqual([])
  }
})

test("a view without its content is not measured, and never counts as good", async ({ browser }) => {
  const reveal = ANSICHTEN.find(({ id }) => id === "37b")!
  const offline = ANSICHTEN.find(({ id }) => id === "81")!
  const rows = await measureAll(browser, [
    offline,
    { ...reveal, id: "ohne Lösung", data: { ...reveal.data, correctAnswer: undefined } },
    { ...offline, id: "leer", shows: "body", content: [], act: (page) => page.evaluate(() => document.querySelector("main")!.replaceChildren()) },
    { ...offline, id: "abgebrochen", act: () => Promise.reject(new Error("kein Bild")) },
    { ...offline, id: "ohne Zeitbalken", timeBar: true },
  ])
  expect(rows.map(({ view, result, failure }) => [view.id, Boolean(result), failure])).toEqual([
    ["81", true, undefined],
    ["ohne Lösung", false, "fehlt auf dem Bild: 42"],
    ["leer", false, "kein Text auf dem Bild"],
    ["abgebrochen", false, "kein Bild"],
    ["ohne Zeitbalken", false, "kein Zeitbalken auf dem Bild"],
  ])
  const [, ...lines] = table(rows).split("\n")
  expect(lines.map((line) => line.includes("nicht gemessen"))).toEqual([false, true, true, true, true])
})

for (const [token, value, selector] of [
  ["--game-fg", tokens.fields.ink.$value, '[data-audience="presenter"]'],
  ["--scene-fg", tokens.scene.fg.$value, ':root[data-scene="lobby"]'],
] as const) {
  test(`der strenge Lauf meldet den Warteraum mit ${token} = ${value}`, async ({ browser }) => {
    const lobby = ANSICHTEN.find(({ id }) => id === "3")!
    const rows = await measureAll(browser, [{
      ...lobby,
      act: (page) => page.addStyleTag({ content: `${selector} { ${token}: ${value} !important; }` }),
    }])
    for (const pass of PASSES) {
      expect(rows[0]?.result?.[pass].findings, pass).toContainEqual(expect.objectContaining({
        kind: "contrast", color: value.toLowerCase(), text: "Lena",
      }))
    }
    expect(() => assertRun(rows, true)).toThrow(/3 Warteraum.*modern: Lena/)
  })
}

test("der strenge Lauf scheitert bei falschem erwartetem Text", async ({ browser }) => {
  const view = ANSICHTEN.find(({ id }) => id === "78")!
  const rows = await measureAll(browser, [{ ...view, content: ["Absichtlich falscher erwarteter Text"] }])
  expect(() => assertRun(rows, true)).toThrow(/nicht gemessen.*[\s\S]*78 Seite nicht gefunden.*Absichtlich falscher erwarteter Text/)
})

test("a phone is measured at its own size", async ({ browser }) => {
  const { modern } = await measureView(browser, {
    id: "handy", name: "Handy, Frage", audience: "player", status: "SELECT_ANSWER", shows: '[data-testid="question-text"]',
    data: { type: "choice", question: "Wie heisst die Bundesstadt der Schweiz?", answers: ["Zürich", "Bern", "Genf", "Basel"], time: 60, totalPlayer: 24 },
    content: ["Zürich", "Basel"],
    act: async (page) => { expect(page.viewportSize()).toEqual({ width: 390, height: 844 }) },
  })
  expect(modern.texts.length).toBeGreaterThan(5)
  expect(modern.findings.filter(({ kind }) => kind === "size")).toEqual([])
})

test("Ergebnis und Schluss bleiben auf dem Handy lesbar", async ({ browser }) => {
  test.setTimeout(90_000)
  const shots: Ansicht[] = [
    { id: "handy-richtig", name: "Handy, richtige Antwort", audience: "player", status: "SHOW_RESULT",
      data: { correct: true, message: "game:correct", points: 300, myPoints: 1200, rank: 2, aheadOfMe: "Mia" },
      shows: '[data-testid="correct-answer-highlight"]', content: ["Richtig"] },
    { id: "handy-falsch", name: "Handy, falsche Antwort", audience: "player", status: "SHOW_RESULT",
      data: { correct: false, message: "game:wrong", points: 0, myPoints: 1200, rank: 2, aheadOfMe: "Mia", correctAnswer: "Bern" },
      shows: "text=Bern", content: ["Bern"] },
    { id: "handy-schluss", name: "Handy, Schluss", audience: "player", status: "FINISHED",
      data: { subject: "Schweizer Geografie", top: [], rank: 2 },
      shows: '[data-testid="player-finished-new-game"]', content: [] },
  ]
  for (const shot of shots) {
    const result = await measureView(browser, shot)
    for (const pass of PASSES) {
      expect(result[pass].findings.filter(({ kind }) => kind === "contrast"), `${shot.name}, ${pass}`).toEqual([])
    }
  }
})

test("Bronze, Wortwolkenzähler und Pausentafel behalten den Textkontrast", async ({ browser }) => {
  test.setTimeout(90_000)
  for (const id of ["41a", "52", "67"]) {
    const view = ANSICHTEN.find((candidate) => candidate.id === id)!
    const result = await measureView(browser, view)
    for (const pass of PASSES) {
      expect(result[pass].findings.filter(({ kind }) => kind === "contrast"), `${view.name}, ${pass}`).toEqual([])
    }
  }
})

/** A view without a result was not measured, which is never good news. */
interface Row { view: Ansicht, result?: Result, failure?: string }

/** Measures the views side by side. One that cannot be measured does not stop the others. */
async function measureAll(browser: Browser, views: Ansicht[]) {
  const rows: Row[] = []
  const waiting = [...views]
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let view = waiting.shift(); view; view = waiting.shift()) {
      const row: Row = { view }
      rows.push(row)
      try {
        row.result = await measureView(browser, view)
      } catch (error) {
        row.failure = (error instanceof Error ? error.message : String(error)).split("\n")[0]
      }
    }
  }))
  return rows.sort((a, b) => views.indexOf(a.view) - views.indexOf(b.view))
}

function assertRun(rows: Row[], strict: boolean) {
  expect(rows.filter(({ result }) => !result).map(({ view, failure }) => `${view.id} ${view.name}: ${failure}`), "nicht gemessen").toEqual([])
  if (strict) {
    expect(rows.flatMap((row) => PASSES.flatMap((pass) => (row.result?.[pass].findings ?? []).map((finding) =>
      `${row.view.id} ${row.view.name}, ${pass}: ${line(finding)}`,
    ))), "Verstösse").toEqual([])
  }
}

const columns = ["Ansicht", "", "Fläche", ...["heute", "Chrome 100"].flatMap((pass) =>
  [`${pass}: Texte`, "Kontrast", "Grösse", "Spur", "Füllung"])]

function table(rows: Row[]) {
  const cells = [columns, ...rows.map((row) => {
    const { view, result } = row
    return [view.id, view.name, view.audience, ...PASSES.flatMap((pass) => {
      if (!result) return ["nicht gemessen", "", "", "", ""]
      const { findings, texts, timeBar } = result[pass]
      const count = (kind: Finding["kind"]) => String(findings.filter((finding) => finding.kind === kind).length)
      return [String(texts.length), count("contrast"), count("size"), timeBar?.track.toFixed(1) ?? "", timeBar?.fill.toFixed(1) ?? ""]
    })]
  })]
  const widths = columns.map((_, column) => Math.max(...cells.map((row) => row[column]!.length)))
  return cells.map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd()).join("\n")
}

const details = (row: Row) => {
  const { view: { id, name, audience }, result, failure } = row
  if (!result) return `\n${id} ${name} (${audience}): nicht gemessen, ${failure}`
  return PASSES.flatMap((pass) => {
    const { findings, timeBar } = result[pass]
    return [
      `\n${id} ${name} (${audience}, ${pass}): ${findings.length || "keine"} Verstösse`,
      ...findings.map((finding) => `  ${line(finding)}  ${finding.color} auf ${finding.ground}  ${finding.where}`),
      ...(timeBar ? [`  Zeitbalken: Spur ${timeBar.track}:1 (${timeBar.colors.track} auf ${timeBar.colors.ground}), Füllung ${timeBar.fill}:1 (${timeBar.colors.fill} auf der Spur)`] : []),
    ]
  }).join("\n")
}

test("contrast run over every view", async ({ browser }, { project }) => {
  test.setTimeout(900_000)
  const wanted = process.env.CONTRAST_VIEWS?.split(",").map((id) => id.trim()).filter(Boolean)
  const matches = (want: string) => (view: Ansicht) => want === view.id || want === inventoryLine(view)
  expect(wanted?.filter((want) => !ANSICHTEN.some(matches(want))) ?? [], "CONTRAST_VIEWS without a view").toEqual([])
  const views = wanted ? ANSICHTEN.filter((view) => wanted.some((want) => matches(want)(view))) : ANSICHTEN

  const shapes: string[] = []
  let checked = 0
  const rows = await measureAll(browser, views.map((view): Ansicht => ({
    ...view,
    async act(page, game) {
      await view.act?.(page, game)
      await page.locator(view.shows).first().waitFor({ timeout: 60_000 })
      await page.evaluate(() => document.fonts.ready)
      if (view.id === "8") await expect(page.getByRole("alertdialog").locator(".lucide-x")).toHaveCSS("stroke-width", "2px")
      if (view.id === "36") await expect(page.locator("[data-tile] .lucide-check").first()).toHaveCSS("stroke-width", "4px")
      if (view.id === "47a") await expect(page.getByTestId("resume-game")).toHaveCSS("text-decoration-line", "none")
      const issues = await page.evaluate(formViolations, 1)
      checked++
      for (const issue of issues) shapes.push(`${view.id} ${view.name}: ${issue}`)
    },
  })))
  const out = join(project.outputDir, "contrast")
  const report = table(rows)
  const missing = rows.filter(({ result }) => !result).length
  const summary = PASSES.map((pass) => {
    const findings = rows.reduce((sum, row) => sum + (row.result?.[pass].findings.length ?? 0), 0)
    return `${pass}: ${findings} Verstösse, ${missing} nicht gemessen (${rows.length - missing}/${rows.length})`
  }).join("\n")
  await mkdir(out, { recursive: true })
  await writeFile(join(out, "contrast.json"), JSON.stringify(rows.map((row) => {
    const { view: { id, name, audience }, result, failure } = row
    if (!result) return { id, name, audience, state: "nicht gemessen", failure }
    const [modern, chrome100] = PASSES.map((pass) => ({ ...result[pass], texts: result[pass].texts.length }))
    return { id, name, audience, state: "gemessen", modern, chrome100 }
  }), null, 2))
  await writeFile(join(out, "contrast.txt"), `${report}\n\n${summary}\n${rows.map(details).join("\n")}\n`)
  console.log(`\n${report}${wanted ? `\n${rows.map(details).join("\n")}` : ""}\n\n${summary}\nEinzelheiten: ${out}`)

  console.log(`Formensprache: ${checked}/${views.length} Ansichten geprüft, ${shapes.length} Verstösse`)
  expect.soft(shapes.sort(), "Formensprache").toEqual([])
  assertRun(rows, process.env.CONTRAST_STRICT === "1")
  for (const { view, result } of rows) {
    if (view.audience !== "presenter" || !view.experience) continue
    for (const pass of PASSES) {
      const sample = result![pass]
      expect.soft(sample.texts, `${view.name}, ${pass}`).toContain(deGame.controls.autoMode)
      expect.soft(sample.findings.filter(({ kind, text }) => kind === "contrast" && text === deGame.controls.autoMode),
        `${view.name}, ${pass}`).toEqual([])
    }
  }
})

// Computed CSS, including mixed corners. A single bad edge must fail the view. Lines of 1px are
// allowed between the rows of the manager only, so a view of the game can ask for 2px.
function formViolations(thinnest: number) {
  const issues = new Set<string>()
  // useDisplayTypeScale scales the 4px corner (.25rem) with the projector resolution.
  const corner = parseFloat(getComputedStyle(document.documentElement).fontSize) / 4
  const flat = (r: string) => r === "0px" || r === "4px" || (r.endsWith("px") && Math.abs(Number(r.slice(0, -2)) - corner) < 0.001)
  const controls = "button, a[href], input, select, textarea, [role=button], [role=switch], [role=radio], [role=checkbox], [role=slider]"
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    if (!el.offsetWidth || !el.offsetHeight) continue
    const css = getComputedStyle(el)
    if (css.visibility !== "visible" || css.opacity === "0" || css.clip === "rect(0px, 0px, 0px, 0px)") continue
    const report = (issue: string) => issues.add(`${issue}: ${el.dataset.testid ?? el.tagName} ${el.className}`)
    const corners = [css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomRightRadius, css.borderBottomLeftRadius]
    if (!corners.every(flat)) {
      // Only switch thumbs have 2px corners. Avatars, pins, radio dots and slider grips are circles.
      const thumb = el.matches("[role=switch] span > span:only-child") && corners.every(r => r === "2px")
      const round = (r: string) => r === "50%" || r === "100%" || (r.endsWith("px") && Number(r.slice(0, -2)) >= el.offsetWidth / 2)
      const circle = el.offsetWidth === el.offsetHeight && corners.every(round)
      const marker = el.matches("[data-avatar], [data-testid=drop-pin-reveal-pin], input[type=radio], [role=option] > span[aria-hidden], [data-testid=prepared-slider] span")
      if (!thumb && !(circle && marker)) report("Radius " + css.borderRadius)
    }
    if (el.matches(controls) && (css.boxShadow !== "none" || css.filter.includes("drop-shadow("))) report("Schatten")
    for (const side of ["borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "outlineWidth"] as const) {
      const width = parseFloat(css[side])
      // The fields of the entry carry a wide ring in yellow while they have the focus.
      if (side === "outlineWidth" && width === 5 && el.matches(".entry input:focus")) continue
      if (width && (width < thinnest || width > 4)) report(`Linie ${css[side]} (${side})`)
    }
  }
  return [...issues]
}

test("die Formensprache gilt auch auf dem Handy der Lehrperson", async ({ page }) => {
  test.setTimeout(180_000)
  const shapes: string[] = []
  for (const id of ["44", "45", "46", "52", "53", "55", "56"]) {
    const view = ANSICHTEN.find((view) => view.id === id)!
    await open(page, view, "", { width: 390, height: 844 })
    for (const issue of await page.evaluate(formViolations, 2)) shapes.push(`${id} ${view.name}: ${issue}`)
  }
  expect(shapes).toEqual([])
})

test("der Formenwächter lässt im Finale weder Punkte noch Streifen durch", async ({ page }) => {
  await open(page, ANSICHTEN.find(view => view.id === "81")!)
  await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `
    <div data-testid="hud-answer-counter"><span style="display:block;width:16px;height:16px;border-radius:50%"></span></div>
    <ol data-testid="finale-container">
      <li class="border-l-8" style="border-left:8px solid">
        <span class="rounded-full" style="display:block;width:16px;height:16px;border-radius:50%"></span>
        <span class="rounded-t-full" style="display:block;width:16px;height:16px;border-radius:8px 8px 0 0"></span>
      </li>
    </ol>`))
  expect(await page.evaluate(formViolations, 1)).toEqual([
    "Radius 50%: SPAN ", "Linie 8px (borderLeftWidth): LI border-l-8", "Radius 50%: SPAN rounded-full", "Radius 8px 8px 0px 0px: SPAN rounded-t-full",
  ])
})

test("der Formenwächter meldet auch eine einzelne Ecke, Linie und einen Schatten", async ({ page }) => {
  await open(page, ANSICHTEN.find(view => view.id === "81")!)
  const button = page.getByRole("button").first()
  await button.evaluate(el => {
    el.style.borderTopRightRadius = "8px"
    el.style.borderBottom = "5px solid"
    el.style.boxShadow = "0 2px 4px"
  })
  expect(await page.evaluate(formViolations, 1)).toEqual([
    expect.stringContaining("Radius"), expect.stringContaining("Schatten"), expect.stringContaining("Linie 5px"),
  ])
})
