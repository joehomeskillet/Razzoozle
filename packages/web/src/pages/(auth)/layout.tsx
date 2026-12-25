import { Brand } from "@razzoozle/web/components/Background"
import Button from "@razzoozle/web/components/Button"
import LanguageSwitcher from "@razzoozle/web/components/LanguageSwitcher"
import Loader from "@razzoozle/web/components/Loader"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { createFileRoute, Outlet, useLocation } from "@tanstack/react-router"
import { ArrowLeft, Info, MessageCircleQuestionMark, Monitor, Trophy } from "lucide-react"
import { useLayoutEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

const AuthLayout = () => {
  const { isConnected } = useSocket()
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const manager = pathname !== "/"
  const { theme } = useThemeStore()
  const player = usePlayerStore((state) => state.player)
  const showPin = !manager && !player
  const entry = useRef<HTMLElement>(null)
  const about = useRef<HTMLDialogElement>(null)

  // iOS keeps the layout viewport tall when its keyboard covers the form.
  useLayoutEffect(() => {
    const node = entry.current!
    const viewport = window.visualViewport
    const resize = () => {
      const height = viewport?.height ?? window.innerHeight
      node.style.height = `${height}px`
      node.toggleAttribute("data-compact", height < 525 && window.innerWidth < 960)
    }
    resize()
    viewport?.addEventListener("resize", resize)
    window.addEventListener("resize", resize)
    return () => {
      viewport?.removeEventListener("resize", resize)
      window.removeEventListener("resize", resize)
    }
  }, [])

  return (
    <section ref={entry} className="entry flex flex-col overflow-y-auto touch-pan-y" data-login={manager || undefined}>
      <header className="flex items-center justify-between">
        {manager ? (
          <a href="/"><ArrowLeft aria-hidden />{t("common:entry.back")}</a>
        ) : (
          <a href="/manager"><Monitor aria-hidden />{t("common:entry.teachers")}</a>
        )}
        <LanguageSwitcher entry />
      </header>

      <div
        className="entry-body"
        data-pin={showPin || undefined}
        onFocus={({ target, currentTarget }) => {
          const digit = target.dataset.pinDigit
          if (digit !== undefined) currentTarget.style.setProperty("--gaze", `${Number(digit) * 2 - 5}px`)
        }}
      >
        <div className="entry-brand">
          <Brand theme={theme} />
        </div>
        {isConnected ? <Outlet /> : (
          <div role="status" className="text-center text-xl font-bold">
            <Loader className="mx-auto h-12" />
            {t("common:loading")}
          </div>
        )}
      </div>

      <footer className="relative flex items-center justify-center">
        {showPin && (
          <>
            <a href="/submit"><MessageCircleQuestionMark aria-hidden />{t("submit:form.title")}</a>
            <a href="/trophies"><Trophy aria-hidden />{t("game:achievements.gallery.title")}</a>
          </>
        )}
        {theme.showBranding && (
          <>
            <Button
              variant="ghost"
              size="icon"
              className="entry-info"
              aria-label={t("common:entry.about")}
              onClick={() => about.current?.showModal()}
            >
              <Info aria-hidden />
            </Button>
            <dialog ref={about} aria-label={t("common:entry.about")} className="m-auto rounded-2xl bg-surface p-6 text-center">
              {/* oxlint-disable-next-line no-undef */}
              <p className="text-lg font-bold">Razzoozle · v{__APP_VERSION__}</p>
              <a href="https://github.com/joehomeskillet/Razzoozle" target="_blank" rel="noopener noreferrer">
                {t("common:entry.source")}
              </a>
              <Button className="entry-send" onClick={() => about.current?.close()}>{t("common:close")}</Button>
            </dialog>
          </>
        )}
      </footer>
    </section>
  )
}

export const Route = createFileRoute("/(auth)")({
  component: AuthLayout,
  validateSearch: ({ pin, redirect }: Record<string, unknown>): {
    pin?: string
    redirect?: string
  } => ({
    // The router parses decimal PINs as numbers and keeps leading zeros in strings.
    pin: typeof pin === "string" || typeof pin === "number" ? String(pin) : undefined,
    // Post-login return path from the manager config auth guard.
    redirect: typeof redirect === "string" ? redirect : undefined,
  }),
})
