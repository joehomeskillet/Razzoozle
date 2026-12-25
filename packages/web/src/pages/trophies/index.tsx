import Background from "@razzoozle/web/components/Background"
import TrophyGallery from "@razzoozle/web/features/game/components/TrophyGallery"
import { createFileRoute } from "@tanstack/react-router"
import { ArrowLeft } from "lucide-react"
import { useTranslation } from "react-i18next"

const TrophiesPage = () => {
  const { t } = useTranslation()

  return (
    <Background field="cream" align="top">
      {/* Internal scroll container (the only place that should scroll).
          h-dvh effective area via parent + flex-1 min-h-0. Body is touch-none. */}
      <div className="flex w-full min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain touch-pan-y touch-pinch-zoom pt-2 pb-4">
        <div className="mx-auto w-full max-w-3xl px-4">
          <a
            href="/"
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
              if (window.history.length <= 1 || !document.referrer.startsWith(`${window.location.origin}/`)) return

              event.preventDefault()
              window.history.back()
            }}
            className="text-primary-readable focus-visible:ring-primary/40 mt-6 mb-2 inline-flex min-h-11 items-center gap-1 rounded text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none"
            aria-label={t("common:back", "Zurück")}
          >
            <ArrowLeft className="size-4" aria-hidden />
            {t("common:back", "Zurück")}
          </a>
          <TrophyGallery />
        </div>
      </div>
    </Background>
  )
}

export const Route = createFileRoute("/trophies/")({
  component: TrophiesPage,
})
