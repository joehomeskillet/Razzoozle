import { useLandscapeFit } from "@razzoozle/web/components/landscapeFit"
import TrophyGallery from "@razzoozle/web/features/game/components/TrophyGallery"
import "@razzoozle/web/features/game/phone/phone.css"
import { useScene } from "@razzoozle/web/features/theme/scene"
import { createFileRoute } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"

const TrophiesPage = () => {
  const { t } = useTranslation()
  useScene("work", "phone")
  useLandscapeFit("none")

  const back = (
    <a
      href="/"
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        if (window.history.length <= 1 || !document.referrer.startsWith(`${window.location.origin}/`)) return

        event.preventDefault()
        window.history.back()
      }}
      className="inline-flex min-h-11 min-w-11 items-center rounded-sm text-base font-semibold underline decoration-2 underline-offset-4"
    >
      {t("common:back")}
    </a>
  )

  return (
    <div className="mx-auto flex h-dvh w-full max-w-3xl flex-col overflow-hidden bg-surface pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-ink">
      <TrophyGallery back={back} />
    </div>
  )
}

export const Route = createFileRoute("/trophies/")({
  component: TrophiesPage,
})
