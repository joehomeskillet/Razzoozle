import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import SoloFooterControls from "./SoloFooterControls"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

it.each([
  [0, false, "game:solo.next"],
  [1, false, "game:solo.finish"],
  [0, true, "game:solo.next"],
  [1, true, "game:solo.finishAssignment"],
])("names the next step of question %i (assignment: %s)", (currentIndex, assignment, label) => {
  const html = renderToStaticMarkup(
    <SoloFooterControls
      autoAdvance={false}
      toggleAutoAdvance={() => {}}
      nextQuestion={() => {}}
      currentIndex={currentIndex}
      questions={[1, 2]}
      assignment={assignment}
    />,
  )
  expect(html.split("<button").at(-1)).toContain(`>${label}<`)
})
