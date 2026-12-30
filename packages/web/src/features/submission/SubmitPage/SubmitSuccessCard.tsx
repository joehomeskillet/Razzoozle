import Button, { buttonClass } from "@razzoozle/web/components/Button"
import { Board } from "@razzoozle/web/features/game/phone/Board"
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
  const content = (
    <div className="flex max-w-md flex-col items-start gap-4 text-ink md:mx-auto md:p-5">
      <h2 ref={heading} tabIndex={-1} className="text-3xl font-bold wrap-anywhere outline-none">
        {t("submit:success.title", { name })}
      </h2>
      <p>{t("submit:success.body")}</p>
      <Button onClick={onReset}>{t("submit:success.again")}</Button>
      <a href="/" className={buttonClass("ghost", "md", "-ml-4")}>{t("common:home")}</a>
    </div>
  )
  return phone
    ? <main className="flex h-dvh flex-col"><Board tone="scene" above={content} /></main>
    : content
}
