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
import { ANSICHTEN, AUSNAHMEN, NICHT_DARSTELLBAR, type Ansicht } from "./fixtures/ansichten"
import { app, buildApp, COLOR_MIX, open, SIZES } from "./fixtures/app"
import { freeze, measure, measureRing, preparePage, takeFallbacks, type Finding, type Measurement, type Ring } from "./fixtures/kontrast"

const PASSES = ["modern", "chrome100"] as const
type Pass = (typeof PASSES)[number]
type Result = Record<Pass, Measurement & { ring?: Ring }>

// A trace of a hundred pages with the whole app in each would not fit into memory.
test.use({ trace: "off", screenshot: "off" })

test.beforeAll(async () => {
  test.setTimeout(300_000)
  await buildApp()
})

async function measureView(browser: Browser, view: Ansicht, css?: string): Promise<Result> {
  const context = await browser.newContext({ locale: "de-CH", reducedMotion: "no-preference" })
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
      if (!view.ring) continue
      result[pass].ring = await measureRing(page)
      if (!result[pass].ring) throw new Error("kein Zeitbalken auf dem Bild")
    }
    const dir = process.env.STAGE_SHOTS_DIR
    if (dir && !css) {
      await page.screenshot({ path: join(dir, `contrast-${view.id}.png`) })
      if (view.audience !== "player") {
        const other = view.audience === "display" ? SIZES.presenter : SIZES.display
        // Resizing a frozen WebGL canvas clears it until the next frame.
        const alternate = await context.newPage()
        await open(alternate, view, "", other)
        await freeze(alternate)
        await takeFallbacks(alternate)
        await alternate.screenshot({ path: join(dir, `contrast-${view.id}-${other.width}.png`) })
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
      await page.getByTestId("game-pin").evaluate((pin) => {
        pin.parentElement!.parentElement!.parentElement!.style.color = "var(--scene-fg)"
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
  <div style="position:relative"><p style="color:#eee">unter leerer Ebene</p><i style="position:absolute;inset:0;pointer-events:none"></i></div>`)
  await page.addStyleTag({ content: "::placeholder { color: #bbb; opacity: 1 }" })
  await freeze(page)
  const { findings } = await measure(page, true)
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
  { ink: "--game-fg", id: "16", text: "Wie heisst die Bundesstadt der Schweiz?", css: '[style*="--game-fg"] { --game-fg: #888888 !important }' },
  { ink: "--scene-fg", id: "76", text: "Warten auf den Spielstart …", css: ":root { --scene-fg: #888888 !important }" },
]) {
  test(`text in ${ink} is reported once it turns grey`, async ({ browser }) => {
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
    return (await measureRing(page))!
  }
  expect((await measured("#CFE7F0", "#9AB3BE", "#000000")).track).toBeCloseTo(1.71, 1)
  const { track, ring, colors } = await measured("#ffffff", "#767676", "#000000")
  expect([track, ring]).toEqual([expect.closeTo(4.54, 1), expect.closeTo(4.62, 1)])
  expect(colors).toEqual({ ground: "#ffffff", track: "#767676", ring: "#000000" })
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
    expect(full[pass].ring!.ring, `16 (${pass})`).toBeGreaterThanOrEqual(3)
    expect(late[pass].ring!.ring, `16b (${pass})`).toBeGreaterThanOrEqual(3)
    expect(custom[pass].ring!.ring, `custom primary (${pass})`).toBeGreaterThanOrEqual(3)
    expect(late[pass].ring!.colors.ring, pass).not.toBe(full[pass].ring!.colors.ring)
    expect(late[pass].ring!.colors.track, pass).toBe(full[pass].ring!.colors.track)
  }
})

test("the experience countdown stays readable on its card during a pause", async ({ browser }) => {
  const pause = ANSICHTEN.find(({ id }) => id === "67")!
  const result = await measureView(browser, { ...pause, content: [...pause.content, "60 s"] })
  for (const pass of PASSES) {
    expect(result[pass].findings.filter(({ kind, text }) => kind === "contrast" && text === "60 s"), pass).toEqual([])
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
    { ...offline, id: "ohne Zeitbalken", ring: true },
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
  ["--game-fg", "#0E1120", '[data-audience="presenter"]'],
  ["--scene-fg", "#0F2639", ':root[data-scene="lobby"]'],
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

test("Bronze und Wortwolkenzähler behalten den Textkontrast", async ({ browser }) => {
  test.setTimeout(90_000)
  for (const id of ["41a", "52"]) {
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
  [`${pass}: Texte`, "Kontrast", "Grösse", "Spur", "Ring"])]

function table(rows: Row[]) {
  const cells = [columns, ...rows.map((row) => {
    const { view, result } = row
    return [view.id, view.name, view.audience, ...PASSES.flatMap((pass) => {
      if (!result) return ["nicht gemessen", "", "", "", ""]
      const { findings, texts, ring } = result[pass]
      const count = (kind: Finding["kind"]) => String(findings.filter((finding) => finding.kind === kind).length)
      return [String(texts.length), count("contrast"), count("size"), ring?.track.toFixed(1) ?? "", ring?.ring.toFixed(1) ?? ""]
    })]
  })]
  const widths = columns.map((_, column) => Math.max(...cells.map((row) => row[column]!.length)))
  return cells.map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd()).join("\n")
}

const details = (row: Row) => {
  const { view: { id, name, audience }, result, failure } = row
  if (!result) return `\n${id} ${name} (${audience}): nicht gemessen, ${failure}`
  return PASSES.flatMap((pass) => {
    const { findings, ring } = result[pass]
    return [
      `\n${id} ${name} (${audience}, ${pass}): ${findings.length || "keine"} Verstösse`,
      ...findings.map((finding) => `  ${line(finding)}  ${finding.color} auf ${finding.ground}  ${finding.where}`),
      ...(ring ? [`  Zeitbalken: Spur ${ring.track}:1 (${ring.colors.track} auf ${ring.colors.ground}), Füllung ${ring.ring}:1 (${ring.colors.ring} auf der Spur)`] : []),
    ]
  }).join("\n")
}

test("contrast run over every view", async ({ browser }, { project }) => {
  test.setTimeout(900_000)
  const wanted = process.env.CONTRAST_VIEWS?.split(",").map((id) => id.trim()).filter(Boolean)
  const matches = (want: string) => (view: Ansicht) => want === view.id || want === inventoryLine(view)
  expect(wanted?.filter((want) => !ANSICHTEN.some(matches(want))) ?? [], "CONTRAST_VIEWS without a view").toEqual([])
  const views = wanted ? ANSICHTEN.filter((view) => wanted.some((want) => matches(want)(view))) : ANSICHTEN

  const rows = await measureAll(browser, views)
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

  assertRun(rows, process.env.CONTRAST_STRICT === "1")
})
