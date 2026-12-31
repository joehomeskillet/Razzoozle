import "@fontsource-variable/rubik/wght.css"
import "../../index.css"
import { createRoot } from "react-dom/client"
import { StageBoard } from "../../features/game/components/stage/StageBoard"
import { stageBoardQuestionSize } from "../../features/game/utils/answers"
import deCommon from "../../locales/de/common.json"

const params = new URLSearchParams(location.search)
const presenter = params.has("presenter")
const variant = params.get("variant")
const question = "Wie heisst die Bundesstadt der Schweiz?"
const longQuestion = Array.from({ length: 15 }, () => "Welche Stadt hat diesen See?").join("  \n").slice(0, 450)
const upperQuestion = variant === "long-above" ? longQuestion : variant === "long-below" ? "Welche Stadt?" : question
const heading = (text: string) => (
  <div className={stageBoardQuestionSize(text)}>
    <h2 className="whitespace-pre-line text-stage-title font-bold">{text}</h2>
  </div>
)

createRoot(document.getElementById("root")!).render(
  <div className="flex h-screen flex-col bg-surface font-display">
    {presenter && (
      <header className="flex shrink-0 items-center justify-end bg-surface p-4 text-ink">
        <button className="min-h-11 px-4 font-bold" type="button">{deCommon.exit}</button>
      </header>
    )}
    {/* Classic GameWrapper reserves this padding after the toolbar, with or without controls. */}
    <main className="flex min-h-0 flex-1 flex-col px-4 pt-2 pb-4">
      <div className="flex min-h-0 w-full flex-1 flex-col">
        <StageBoard
          tone={variant === "auto" ? "light" : "split"}
          edge={variant === "auto" ? "auto" : "fixed"}
          orientation={variant === "vertical" ? "vertical" : "horizontal"}
          above={heading(upperQuestion)}
          below={variant === "long-below" ? heading(longQuestion) : <p className="text-stage-row font-bold">Bern</p>}
        />
      </div>
    </main>
  </div>,
)
