import Button, { buttonClass } from "@razzoozle/web/components/Button"
import { FigureScene } from "@razzoozle/web/components/FigureScene"
import { useCharactersOn } from "@razzoozle/web/features/characters/useCharacters"
import { Board } from "@razzoozle/web/features/game/phone/Board"
import { PhoneFigure } from "@razzoozle/web/features/game/phone/PhoneFigure"
import clsx from "clsx"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

export default function SubmitSuccessCard({ name, onReset, phone }: {
  name: string
  onReset: () => void
  phone: boolean
}) {
  const { t } = useTranslation()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  // This card only appears once the server has confirmed the question.
  const celebrate = useCharactersOn("moment") !== "off"
  const content = (
    <div className={clsx("flex max-w-md flex-col items-start gap-4 text-ink md:mx-auto md:p-5", phone && "min-h-0 w-full flex-1 justify-end")}>
      {/* On a phone it takes the room that is left, so the title never moves. */}
      {!phone && celebrate && <div className="relative h-48 w-full"><FigureScene figures="duo" /></div>}
      <h2 ref={heading} tabIndex={-1} className="text-3xl font-bold wrap-anywhere outline-none">
        {t("submit:success.title", { name })}
      </h2>
      <p>{t("submit:success.body")}</p>
      <Button onClick={onReset}>{t("submit:success.again")}</Button>
      <a href="/" className={buttonClass("ghost", "md", "-ml-4")}>{t("common:home")}</a>
    </div>
  )
  return phone
    ? <main className="flex h-dvh flex-col"><Board tone="scene" above={content} figure={celebrate && <PhoneFigure name="notice" />} /></main>
    : content
}
