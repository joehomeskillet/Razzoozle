// AF03 issue 1009 — ActionFooter shell host registry + slot contract.
// Vitest env is node (no jsdom): pure registry tests + renderToStaticMarkup for slot.

import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"
import { ActionFooterOptionsDisclosure } from "@razzoozle/web/components/ui/ActionFooter.primitives"
import {
  ACTION_FOOTER_GRADIENT_CLASS,
  ActionFooterHostProvider,
  ActionFooterHostSlot,
  createActionFooterRegistry,
  setRequiredFooterEnforcement,
  REQUIRED_FOOTER_ENFORCEMENT,
} from "@razzoozle/web/features/manager/contexts/action-footer-host-context"
import ConsoleShell from "@razzoozle/web/features/manager/components/console/ConsoleShell"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import managerEn from "@razzoozle/web/locales/en/manager.json"
import managerEs from "@razzoozle/web/locales/es/manager.json"
import managerFr from "@razzoozle/web/locales/fr/manager.json"
import managerIt from "@razzoozle/web/locales/it/manager.json"
import managerZh from "@razzoozle/web/locales/zh/manager.json"

describe("createActionFooterRegistry", () => {
  it("register returns cleanup and tracks count", () => {
    const reg = createActionFooterRegistry({ strict: true })
    expect(reg.count).toBe(0)
    const unregister = reg.register("play-footer")
    expect(reg.count).toBe(1)
    unregister()
    expect(reg.count).toBe(0)
  })

  it("allows re-register of the same instanceId", () => {
    const reg = createActionFooterRegistry({ strict: true })
    reg.register("same")
    // second register same id — count stays 1 (Set)
    const cleanup = reg.register("same")
    expect(reg.count).toBe(1)
    cleanup()
    expect(reg.count).toBe(0)
  })

  it("throws on duplicate distinct instanceIds when strict", () => {
    const reg = createActionFooterRegistry({ strict: true })
    reg.register("a")
    expect(() => reg.register("b")).toThrow(/only one footer/)
  })

  it("reports duplicate via onError when not strict", () => {
    const onError = vi.fn()
    const reg = createActionFooterRegistry({ strict: false, onError })
    reg.register("a")
    reg.register("b")
    expect(onError).toHaveBeenCalledWith(
      expect.stringMatching(/only one footer/),
    )
  })

  it("assertPolicy none + registered throws when strict", () => {
    const reg = createActionFooterRegistry({ strict: true })
    reg.register("x")
    expect(() => reg.assertPolicy("none")).toThrow(/policy "none"/)
  })

  it("assertPolicy required + empty warns by default (migration bridge)", () => {
    const onError = vi.fn()
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const prev = REQUIRED_FOOTER_ENFORCEMENT
    setRequiredFooterEnforcement("warn")
    const reg = createActionFooterRegistry({ strict: true, onError })
    expect(() => reg.assertPolicy("required")).not.toThrow()
    expect(onError).toHaveBeenCalled()
    expect(warn).toHaveBeenCalled()
    setRequiredFooterEnforcement(prev)
    warn.mockRestore()
  })

  it("assertPolicy required + empty throws when enforcement is error", () => {
    const prev = REQUIRED_FOOTER_ENFORCEMENT
    setRequiredFooterEnforcement("error")
    const reg = createActionFooterRegistry({ strict: true })
    expect(() => reg.assertPolicy("required")).toThrow(/policy "required"/)
    setRequiredFooterEnforcement(prev)
  })

  it("subscribe notifies on register/unregister", () => {
    const reg = createActionFooterRegistry({ strict: true })
    const listener = vi.fn()
    const unsub = reg.subscribe(listener)
    reg.register("z")
    expect(listener).toHaveBeenCalled()
    unsub()
  })
})

describe("ActionFooterHostSlot (SSR markup)", () => {
  it("renders host footer with data-testid inside provider", () => {
    // registrationCount starts at 0; Lead-Decision 2026-08-02: footer slot
    // ALWAYS renders — no `:empty` collapse anymore.
    const html = renderToStaticMarkup(
      <ActionFooterHostProvider
        activeKey="play"
        footerPolicy="optional"
        strict={false}
      >
        <div className="console-shell">
          <ActionFooterHostSlot />
        </div>
      </ActionFooterHostProvider>,
    )
    expect(html).toContain('data-testid="console-action-footer-host"')
    expect(html).not.toContain("empty:h-0")
    expect(html).toContain('data-registered="0"')
  })

  it("uses a solid surface below the gradient header and reserves the band", () => {
    const footerHtml = renderToStaticMarkup(
      <ActionFooterHostProvider activeKey="play" strict={false}>
        <ActionFooterHostSlot />
      </ActionFooterHostProvider>,
    )
    const shellHtml = renderToStaticMarkup(
      <ConsoleShell
        brand={<span>Razzoozle</span>}
        title="Manager"
        nav={[]}
        activeKey="play"
        onSelect={() => {}}
      >
        <div>Content</div>
      </ConsoleShell>,
    )
    const headerClass = /<header[^>]*class="([^"]+)"/.exec(shellHtml)?.[1]

    expect(ACTION_FOOTER_GRADIENT_CLASS).toBe(
      "bg-gradient-to-r from-[var(--accent-tint)] to-[var(--surface)]",
    )
    expect(footerHtml).toContain("bg-[var(--surface)]")
    expect(footerHtml).not.toContain("bg-gradient-to-r")
    expect(headerClass).toContain(ACTION_FOOTER_GRADIENT_CLASS)
    expect(footerHtml).toContain("border-t")
    expect(footerHtml).toContain("border-[var(--line)]")
    expect(footerHtml).toContain("shadow-[var(--shadow-flat)]")
    expect(footerHtml).toContain("env(safe-area-inset-bottom)")
    // Lead-Decision 2026-08-02: footer band stays reserved even when empty
    expect(footerHtml).not.toContain("empty:h-0")
    expect(footerHtml).not.toContain("empty:border-0")
    expect(footerHtml).not.toContain("empty:p-0")
    expect(footerHtml).not.toContain("empty:shadow-none")
    // Footer-height-jump fix: min-h reserves the FULL populated-row height
    // (border + padding + 44px button/icon row) — not just chrome padding —
    // so tabs without a registered action render at the same height as tabs
    // with one (measured: both 69px in a real browser, see WP report).
    expect(footerHtml).toContain("min-h-[4.3125rem]")
  })

  it.each([
    ["de", managerDe, "Seitenaktionen", "Optionen"],
    ["en", managerEn, "Page actions", "Options"],
    ["es", managerEs, "Acciones de la página", "Opciones"],
    ["fr", managerFr, "Actions de la page", "Options"],
    ["it", managerIt, "Azioni della pagina", "Opzioni"],
    ["zh", managerZh, "页面操作", "选项"],
  ] as const)(
    "localizes the footer landmark and mobile disclosure in %s",
    async (lng, manager, footerLabel, optionsLabel) => {
      const i18n = createInstance()
      await i18n.init({
        lng,
        fallbackLng: false,
        ns: ["manager"],
        resources: { [lng]: { manager } },
      })

      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ActionFooterHostProvider activeKey="play" strict={false}>
            <ActionFooterHostSlot />
            <ActionFooterOptionsDisclosure>
              Controls
            </ActionFooterOptionsDisclosure>
          </ActionFooterHostProvider>
        </I18nextProvider>,
      )

      expect(html).toContain("<footer")
      expect(html).toContain(`aria-label="${footerLabel}"`)
      expect(html).toContain("<summary")
      expect(html).toContain(`>${optionsLabel}</span>`)
    },
  )
})
