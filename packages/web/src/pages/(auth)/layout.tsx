import { Brand } from "@razzoozle/web/components/Background"
import Button from "@razzoozle/web/components/Button"
import { figuresFor, landscapeHeight, useLandscapeFit } from "@razzoozle/web/components/landscapeFit"
import LanguageSwitcher from "@razzoozle/web/components/LanguageSwitcher"
import Loader from "@razzoozle/web/components/Loader"
import { useCharacters } from "@razzoozle/web/features/characters/useCharacters"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { LOCALE_RETRY_INTERVAL_MS, retryJoinTranslations } from "@razzoozle/web/i18n"
import { createFileRoute, Outlet, useLocation } from "@tanstack/react-router"
import { ArrowLeft, Info, MessageCircleQuestionMark, Monitor, Trophy } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const sourceUrl = "https://github.com/joehomeskillet/Razzoozle"

const AuthLayout = () => {
  const { isConnected } = useSocket()
  const { t, i18n } = useTranslation()
  const { pathname } = useLocation()
  const manager = pathname !== "/"
  const { theme } = useThemeStore()
  const player = usePlayerStore((state) => state.player)
  const showPin = !manager && !player
  const characters = useCharacters("entry")
  // Raz and Zoo look to the middle again on the name step and keep nothing for the next page.
  useEffect(() => {
    if (showPin) return () => { document.documentElement.style.removeProperty("--gaze") }
  }, [showPin])
  const hasJoinCopy = i18n.exists("join:join.prompt")
  const needsJoinCopy = !manager && !hasJoinCopy
  // oxlint-disable-next-line no-undef
  const retryCopy = needsJoinCopy ? __JOIN_RETRY_COPY__ : undefined
  useEffect(() => {
    if (!needsJoinCopy) return
    const timer = setInterval(retryJoinTranslations, LOCALE_RETRY_INTERVAL_MS)
    window.addEventListener("online", retryJoinTranslations)
    return () => {
      clearInterval(timer)
      window.removeEventListener("online", retryJoinTranslations)
    }
  }, [needsJoinCopy])
  // A lost connection must not take the typed PIN, name or class list away.
  const [joinOpened, setJoinOpened] = useState(false)
  if (isConnected && !manager && !joinOpened) setJoinOpened(true)
  const showForm = manager ? isConnected : hasJoinCopy && (isConnected || joinOpened)
  const entry = useRef<HTMLElement>(null)
  const [hasRoom, setHasRoom] = useState(true)
  useLandscapeFit(hasRoom ? "full" : "none")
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
      const compact = height < 525 && window.innerWidth < 960 && !!node.querySelector("input:focus")
      node.toggleAttribute("data-compact", compact)
      // The figures give way to the keyboard, which stands in front of them, and to a form that
      // needs their place, on an upright phone also to every error and to the sign-in.
      const phone = figuresFor("phone", window.innerWidth, window.innerHeight) === "duo"
      const tablet = !phone && window.innerWidth < window.innerHeight
      const keyboard = compact || (tablet && window.innerHeight - height >= 120)
      const free = height - [...node.children].reduce((sum, child) => sum + (child as HTMLElement).offsetHeight, 0)
      setHasRoom(!keyboard && !(phone && (manager || node.querySelector('[role="alert"]'))) &&
        // On a tablet the form keeps the middle, so only the room below it counts.
        landscapeHeight("start", "phone", "full", window.innerWidth, window.innerHeight) <= (tablet ? free / 2 : free))
    }
    resize()
    const form = new ResizeObserver(resize)
    form.observe(node.querySelector(".entry-body")!)
    node.addEventListener("focusin", resize)
    node.addEventListener("focusout", resize)
    viewport?.addEventListener("resize", resize)
    window.addEventListener("resize", resize)
    return () => {
      form.disconnect()
      node.removeEventListener("focusin", resize)
      node.removeEventListener("focusout", resize)
      viewport?.removeEventListener("resize", resize)
      window.removeEventListener("resize", resize)
    }
  }, [manager])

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
          if (digit === undefined) return
          currentTarget.style.setProperty("--gaze", `${Number(digit) * 3 - 7.5}px`)
          // The figures stand outside of this element (__root.tsx). They know left, middle and
          // right and turn their eyes less than half as far as they could.
          if (characters === "full") {
            document.documentElement.style.setProperty("--gaze", `${(Math.floor(Number(digit) / 2) - 1) * 25}deg`)
          }
        }}
      >
        <div className="entry-brand">
          <Brand theme={theme} />
        </div>
        {showForm ? <Outlet /> : needsJoinCopy ? (
          <Button type="button" className="entry-send" onClick={retryJoinTranslations}>
            {retryCopy?.[i18n.language.split("-")[0]] ?? retryCopy?.en}
          </Button>
        ) : (
          <div role="status" className="text-center text-xl font-bold">
            <Loader className="mx-auto h-12" />
            {t("common:loading")}
          </div>
        )}
      </div>

      <footer className="relative flex items-center justify-center">
        {showPin && hasJoinCopy && (
          <>
            <a href="/submit"><MessageCircleQuestionMark aria-hidden />{t("submit:form.title")}</a>
            <a href="/trophies"><Trophy aria-hidden />{t("join:achievements.gallery.title")}</a>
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
            <dialog ref={about} aria-label={t("common:entry.about")} className="m-auto rounded-sm border-2 border-ink bg-surface p-6 text-left">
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
