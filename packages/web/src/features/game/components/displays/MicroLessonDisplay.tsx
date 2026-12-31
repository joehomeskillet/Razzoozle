import { MicroLessonViewer } from "@razzoozle/web/features/game/components/answers/MicroLessonViewer"

interface Props {
  answers?: string[]
  stage?: boolean
}

/** The lesson itself, as the class has just read it. */
export function MicroLessonDisplay({ answers, stage }: Props) {
  const content = answers?.join("\n").trim()

  return content
    ? <MicroLessonViewer stage={stage} className={stage ? undefined : "lg:min-h-0 lg:overflow-y-auto"} slides={[{ id: "s1", title: "", content, type: "text" }]} />
    : null
}
