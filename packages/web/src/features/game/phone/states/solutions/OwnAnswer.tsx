import { useTranslation } from "react-i18next"

export function OwnAnswer({ value, numeric }: { value: string; numeric?: boolean }) {
  const { t } = useTranslation()
  return <p className="phone-text wrap-anywhere">{t(numeric ? "game:phone.result.ownNumber" : "game:phone.result.ownText", { value })}</p>
}
