import type { PlayerStatusDataMap } from "@razzoozle/common/types/game/status"
import Loader from "@razzoozle/web/components/Loader"
import { useTranslation } from "react-i18next"

interface Props {
  data: PlayerStatusDataMap["WAIT"]
}

const Wait = ({ data: { text } }: Props) => {
  const { t } = useTranslation()

  return (
    <section className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center">
      <div className="flex flex-col items-center gap-2 text-center text-scene-fg">
        <Loader className="h-30" />
        <h2 className="text-3xl font-bold md:text-4xl">{t(text)}</h2>
      </div>
    </section>
  )
}

export default Wait
