import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

interface ConnectionNoticeProps {
  connected: boolean
  synced: boolean
  canAnswer: boolean
  children?: ReactNode
}

/** Whether the boards below show the lost connection in place of their lower field. */
export const ConnectionLost = createContext(false)

/** Mount during play. The surrounding view drops this notice at FINISHED. */
export function ConnectionNotice({ connected, synced, canAnswer, children }: ConnectionNoticeProps) {
  const { t } = useTranslation()
  const [notice, setNotice] = useState<"lost" | "restored" | null>(null)
  const ready = connected && synced

  useEffect(() => {
    if (!ready) {
      if (notice === "lost") return
      if (notice === "restored") setNotice(null)
      const timer = setTimeout(() => setNotice("lost"), 1000)
      return () => clearTimeout(timer)
    }
    if (notice === "lost") setNotice("restored")
    if (notice === "restored") {
      const timer = setTimeout(() => setNotice(null), 2000)
      return () => clearTimeout(timer)
    }
  }, [ready, notice])

  return (
    <>
      <ConnectionLost value={notice === "lost"}>{children}</ConnectionLost>
      {notice === "restored" && ready && (
        <p role="status" className="phone-text shrink-0 bg-brand-primary px-5 py-3 text-primary-contrast-text">
          {t(canAnswer ? "game:phone.notices.connection.canAnswer" : "game:phone.notices.connection.restored")}
        </p>
      )}
    </>
  )
}

/** Stands in the lower field of a board while the connection is lost. */
export function LostNotice() {
  const { t } = useTranslation()
  if (!useContext(ConnectionLost)) return null
  return (
    <div role="status" className="flex flex-col gap-2">
      <p className="phone-word">{t("game:phone.notices.connection.lost")}</p>
      <p className="phone-text">{t("game:phone.notices.connection.description")}</p>
    </div>
  )
}
