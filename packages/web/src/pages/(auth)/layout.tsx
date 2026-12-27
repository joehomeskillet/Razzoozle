import { Brand } from "@razzoozle/web/components/Background"
import Button from "@razzoozle/web/components/Button"
import LanguageSwitcher from "@razzoozle/web/components/LanguageSwitcher"
import Loader from "@razzoozle/web/components/Loader"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { createFileRoute, Outlet, useLocation } from "@tanstack/react-router"
import { ArrowLeft, Info, MessageCircleQuestionMark, Monitor, Trophy } from "lucide-react"
import { useLayoutEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const sourceUrl = "https://github.com/joehomeskillet/Razzoozle"

const AuthLayout = () => {
  const { isConnected } = useSocket()
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const manager = pathname !== "/"
  const { theme } = useThemeStore()
  const player = usePlayerStore((state) => state.player)
  const showPin = !manager && !player
  // A lost connection must not take the typed PIN, name or class list away.
  const [joinOpened, setJoinOpened] = useState(false)
  if (isConnected && !manager && !joinOpened) setJoinOpened(true)
  const entry = useRef<HTMLElement>(null)
  const about = useRef<HTMLDialogElement>(null)
  // oxlint-disable-next-line no-undef
  const version = `Razzoozle - v${__APP_VERSION__}`

  // iOS keeps the layout viewport tall when its keyboard covers the form.
  useLayoutEffect(() => {
    const node = entry.current!
    const viewport = window.visualViewport
    const resize = () => {
      const height = viewport?.height ?? window.innerHeight
      node.style.height = `${height}px`
      node.toggleAttribute(
        "data-compact",
        height < 525 && window.innerWidth < 960 && !!node.querySelector("input:focus"),
      )
    }
    resize()
    node.addEventListener("focusin", resize)
    node.addEventListener("focusout", resize)
    viewport?.addEventListener("resize", resize)
    window.addEventListener("resize", resize)
    return () => {
      node.removeEventListener("focusin", resize)
      node.removeEventListener("focusout", resize)
      viewport?.removeEventListener("resize", resize)
      window.removeEventListener("resize", resize)
    }
  }, [])

  return (
    <section ref={entry} className="entry flex flex-col overflow-y-auto touch-pan-y touch-pinch-zoom" data-login={manager || undefined}>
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
        onMouseDown={(event) => {
          // Keep the button under the pointer until click, even with the keyboard open.
          if (entry.current?.hasAttribute("data-compact") && (event.target as Element).closest("button")) {
            event.preventDefault()
          }
        }}
        onFocus={({ target, currentTarget }) => {
          const digit = target.dataset.pinDigit
          if (digit !== undefined) currentTarget.style.setProperty("--gaze", `${Number(digit) * 2 - 5}px`)
        }}
      >
        <div className="entry-brand">
          <Brand theme={theme} />
        </div>
        {isConnected || (!manager && joinOpened) ? <Outlet /> : (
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
            <a
              href={sourceUrl}
              className="entry-info"
              aria-label={`${t("common:entry.about")} · ${version}`}
              aria-haspopup="dialog"
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                event.preventDefault()
                about.current?.showModal()
              }}
            >
              <Info aria-hidden />
            </a>
            <dialog ref={about} aria-label={t("common:entry.about")} className="m-auto rounded-2xl bg-surface p-6 text-center">
              {/* oxlint-disable-next-line no-undef */}
              <p className="text-lg font-bold">Razzoozle · v{__APP_VERSION__}</p>
              <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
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
