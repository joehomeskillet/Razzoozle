/**
 * Dev-only preview of the drop-pin question editor with a portrait picture.
 * Open via Vite: /drop-pin-preview.html?w=0.05 — `w` is the width of the stored
 * zone, without it no zone is stored, `x` its left edge. `space=frame` loads a legacy question,
 * `margin=1` adds a second zone in the margin left of the picture.
 * The JSON below the editor is the question as a save would send it. Used by
 * e2e/drop-pin-editor.spec.ts.
 */

import type { Question } from "@razzoozle/common/types/game"
import { createElement, Fragment } from "react"
import { createRoot } from "react-dom/client"

import "@fontsource-variable/rubik/wght.css"
import "../i18n"
import QuestionEditorDropPin from "../features/quizz/components/QuestionEditor/QuestionEditorDropPin"
import {
  QuizzEditorProvider,
  useQuizzEditor,
} from "../features/quizz/contexts/quizz-editor-context"
import { projectQuestionForSave } from "../features/quizz/questionTypeTransition"

const params = new URLSearchParams(location.search)
const width = Number(params.get("w"))
const hotspots = [
  { x: Number(params.get("x") ?? 0.4), y: 0.3, w: width, h: 0.4 },
  ...(params.has("margin") ? [{ x: 0.02, y: 0.3, w: 0.1, h: 0.4 }] : []),
]

const canvas = document.createElement("canvas")
canvas.width = 300
canvas.height = 400
canvas.getContext("2d")?.fillRect(0, 0, 300, 400)

const question: Question = {
  type: "drop-pin",
  question: "Wo?",
  media: { type: "image", url: canvas.toDataURL() },
  cooldown: 5,
  time: 20,
  ...(params.get("space") === "frame" ? {} : { hotspotSpace: "image" }),
  ...(width ? { hotspots } : {}),
}

const Saved = () => {
  const { currentQuestion } = useQuizzEditor()
  const { hotspots = [], hotspotSpace } = projectQuestionForSave(currentQuestion)

  return createElement(
    "output",
    { "data-testid": "saved" },
    JSON.stringify({ hotspots, hotspotSpace }),
  )
}

const root = document.getElementById("root")

if (!root) {
  throw new Error("Root element not found")
}

createRoot(root).render(
  createElement(
    QuizzEditorProvider,
    { initialData: { id: "drop-pin-preview", subject: "Karte", questions: [question] } },
    createElement(Fragment, null, createElement(QuestionEditorDropPin), createElement(Saved)),
  ),
)
