import type { JSX } from "react"
import { useTranslation } from "react-i18next"
import { SoundSheet } from "./SoundSheet"

/** Stands above the board: which question it is, if there is one, and the sound. */
export function PhoneHead({ current, total, label = "game:hud.questionOf" }: {
  current?: number
  total?: number
  /** Another text for the place, such as «Üben, Frage 5 von 10». */
  label?: string
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <header className="flex min-h-14 shrink-0 items-center justify-between gap-4 bg-scene-bg px-5 text-lg/tight font-medium text-scene-fg">
      <span>{current !== undefined && total !== undefined && t(label, { current, total })}</span>
      <SoundSheet />
    </header>
  )
}
