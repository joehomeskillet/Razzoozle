import { storyOfflineLight, storyRatio } from "@razzoozle/web/features/characters/art/story"
import { CharacterArt } from "@razzoozle/web/features/characters/CharacterArt"
import { useCharactersOn } from "@razzoozle/web/features/characters/useCharacters"
import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { PanelFigure, ScenePicture, useSceneSlot } from "./PanelFigure"

interface ConnectionNoticeProps {
  connected: boolean
  synced: boolean
  canAnswer: boolean
  /** No question is open: the lost connection may show its drawing. */
  quiet?: boolean
  children?: ReactNode
}

/** Whether the boards below show the lost connection in place of their lower field. */
export const ConnectionLost = createContext(false)
export const ConnectionQuiet = createContext(false)

/** Mount during play. The surrounding view drops this notice at FINISHED. */
export function ConnectionNotice({ connected, synced, canAnswer, quiet = false, children }: ConnectionNoticeProps) {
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
      <ConnectionQuiet value={quiet}>
        <ConnectionLost value={notice === "lost"}>{children}</ConnectionLost>
      </ConnectionQuiet>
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
  const quiet = useContext(ConnectionQuiet)
  if (!useContext(ConnectionLost)) return null
  return (
    <div role="status" className={quiet ? "flex flex-1 flex-col gap-2" : "flex flex-col gap-2"}>
      <p className="phone-word">{t("game:phone.notices.connection.lost")}</p>
      <p className="phone-text">{t("game:phone.notices.connection.description")}</p>
      {quiet && <LostFigure />}
    </div>
  )
}

/**
 * From 700 px on: at the place of the landscape, which stays until the cable really
 * shows, and where none stands in the room left below the text.
 */
function LostFigure() {
  const figures = useCharactersOn("notice")
  const scene = useSceneSlot()
  if (figures === "off") return null
  if (scene > 0) {
    return (
      // Above the break of a pause: the lost connection is the news.
      <ScenePicture height={scene} testId="lost-picture" className="z-10 hidden [@media(min-height:700px)]:block">
        <CharacterArt src={storyOfflineLight} ratio={storyRatio} className="size-full object-contain" />
      </ScenePicture>
    )
  }
  return (
    // Takes back the gap of the notice.
    <PanelFigure className="-mt-2">
      <CharacterArt src={storyOfflineLight} ratio={storyRatio} className="mt-4 hidden h-24 [@media(min-height:700px)]:block" />
    </PanelFigure>
  )
}
