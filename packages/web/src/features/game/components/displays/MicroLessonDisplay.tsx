import { MicroLessonViewer } from "@razzoozle/web/features/game/components/answers/MicroLessonViewer"

interface Props {
  answers?: string[]
}

/** The lesson itself, as the class has just read it. */
export function MicroLessonDisplay({ answers }: Props) {
  const content = answers?.join("\n").trim()

  return content
    ? <MicroLessonViewer className="lg:min-h-0 lg:overflow-y-auto" slides={[{ id: "s1", title: "", content, type: "text" }]} />
    : null
}
