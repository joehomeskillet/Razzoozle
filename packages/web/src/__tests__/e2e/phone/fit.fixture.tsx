import { useState, type JSX } from "react"
import Button from "../../../components/Button"
import { FitText } from "../../../features/game/phone/FitText"
import { isMotionReduced } from "../../../features/theme/preferences"
import de from "../../../locales/de/common.json"
import fr from "../../../locales/fr/common.json"

function FitBoard() {
  const [padded, setPadded] = useState(false)
  const { lang, dataset } = document.documentElement
  const long = dataset.phoneRun === "long"
  const name = long ? "W".repeat(40) : lang === "fr" ? "Éléonore François" : "Alexander Zimmermann"
  const score = new Intl.NumberFormat(lang === "fr" ? "fr-CH" : "de-CH").format(long ? 1_234_567 : 9_840)
  const moving = dataset.phoneRun === "motion" && !isMotionReduced()

  return (
    <article data-phone-board className="flex h-dvh flex-col bg-field-cream text-field-ink">
      <div data-testid="fit-scroll" className="min-h-0 flex-1 overflow-y-auto p-5">
        <div data-testid="fit-area" className={long ? "min-h-full" : undefined}>
          <div data-testid="fit-motion" className={moving ? "animate-menu-in" : undefined} style={{ animationDuration: "5s" }}>
            <FitText
              as="h1"
              text={name}
              max={60}
              min={long ? 32 : 20}
              className={padded ? "font-bold leading-tight px-6" : "font-bold leading-tight"}
            />
          </div>
        </div>
        <FitText
          as="p"
          text={score}
          max={60}
          min={40}
          className={long ? "mt-32 leading-tight tabular-nums" : "leading-tight tabular-nums"}
        />
      </div>
      <footer data-testid="bar" className="bg-surface p-4">
        <Button className="w-full text-base" type="button" onClick={() => setPadded(true)}>
          {lang === "fr" ? fr.next : de.next}
        </Button>
      </footer>
    </article>
  )
}

export const boards: Record<string, () => JSX.Element> = { fit: FitBoard }
