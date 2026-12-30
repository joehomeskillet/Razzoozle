import { MEDIA_TYPES } from "@razzoozle/common/constants"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { QuestionStage } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import ChoiceGrid from "@razzoozle/web/features/game/components/answers/ChoiceGrid"
import MultiSelectGrid from "@razzoozle/web/features/game/components/answers/MultiSelectGrid"
import { SequencingBoard } from "@razzoozle/web/features/game/components/answers/SequencingBoard"
import SentenceBuilderBoard from "@razzoozle/web/features/game/components/answers/SentenceBuilderBoard"
import SliderInput from "@razzoozle/web/features/game/components/answers/SliderInput"
import WortartenPicker from "@razzoozle/web/features/game/components/answers/WortartenPicker"
import { SlotDropdownBoard } from "@razzoozle/web/features/game/components/answers/SlotDropdownBoard"
import { WordCloudDisplay } from "@razzoozle/web/features/game/components/answers/WordCloudDisplay"
import { BrainstormBoard } from "@razzoozle/web/features/game/components/answers/BrainstormBoard"
import { ConfidenceSelector } from "@razzoozle/web/features/game/components/answers/ConfidenceSelector"
import { MicroLessonViewer } from "@razzoozle/web/features/game/components/answers/MicroLessonViewer"

import AnswersHud, { AnswersTimeBar, PreviewTimeBar } from "@razzoozle/web/features/game/components/states/AnswersHud"
import { useAnswersMusic } from "@razzoozle/web/features/game/hooks/useAnswersMusic"
import { stageTextLines, stageWordsFit } from "@razzoozle/web/features/game/utils/answers"
import { useTranslation } from "react-i18next"

type Props = { data: CommonStatusDataMap["SELECT_ANSWER"]; preview?: { current: number; total: number } }

const Answers = ({ data, preview }: Props) => {
  const {
    question, answers: questionAnswers, media, submittedBy, type, min, max, unit,
    shuffledChunks, shuffledItems, sentence, tokens, segments, slotOptions, matchItems,
  } = data
  const answers = questionAnswers ?? undefined
  const { t } = useTranslation()
  // The clip of the question itself plays alone.
  useAnswersMusic(media?.type !== MEDIA_TYPES.AUDIO && media?.type !== MEDIA_TYPES.VIDEO)

  const isSlider = type === "slider" && min != null && max != null
  const isWortarten = type === "wortarten"
  const isMicroLesson = type === "micro-lesson"
  const isFillBlank = type === "fill-blank" && !!slotOptions?.length
  const isMatching = type === "matching" && !!matchItems?.length
  const isChoiceLike =
    type == null || type === "choice" || type === "boolean" || type === "poll"

  // Keep the authored tile order and the supplied shuffle for word and item banks.
  const answerArea = isChoiceLike ? (
    <ChoiceGrid answers={answers} />
  ) : type === "multiple-select" ? (
    <MultiSelectGrid answers={answers ?? []} />
  ) : isSlider ? (
    <SliderInput min={min} max={max} unit={unit} />
  ) : isWortarten ? (
    <WortartenPicker sentence={sentence} tokens={tokens} />
  ) : type === "sentence-builder" ? (
    <SentenceBuilderBoard chunks={shuffledChunks ?? []} />
  ) : type === "sequencing" ? (
    <SequencingBoard items={shuffledItems ?? []} />
  ) : isFillBlank ? (
    <SlotDropdownBoard slotOptions={slotOptions} segments={segments} />
  ) : isMatching ? (
    <SlotDropdownBoard
      slotOptions={matchItems.map(item => item.options)}
      labels={matchItems.map(item => item.label)}
      i18nPrefix="matching"
    />
  ) : type === "confidence" ? (
    <ConfidenceSelector />
  ) : type === "word-cloud" ? (
    <WordCloudDisplay words={answers?.map(text => ({ text, count: 0 })) ?? []} examples />
  ) : type === "brainstorm" ? (
    <BrainstormBoard ideas={answers?.map((text, i) => ({ id: String(i), text, upvotes: 0 })) ?? []} examples />
  ) : isMicroLesson ? (
    <MicroLessonViewer
      className="mb-2"
      slides={[{ id: "s1", title: "", content: answers?.join("\n") ?? "", type: "text" }]}
    />
  ) : null

  // On the stage: a scale or a few lines of text fit beside the count.
  const reading = isWortarten ? sentence || tokens?.join(" ") : isMicroLesson ? answers?.join("\n") : undefined
  const short = isSlider
    ? stageWordsFit(`${min} ${max} ${unit ?? ""}`, 8)
    : reading !== undefined && stageTextLines(reading, 28) <= 6 && stageWordsFit(reading, 20)
  const board = answerArea && !isChoiceLike && type !== "multiple-select" ? short ? "beside" : "below" : undefined

  return (
    <QuestionStage
      question={question}
      media={media && <QuestionMedia media={media} alt={question} />}
      mediaType={media?.type}
      answers={answers}
      board={board}
      timeBar={preview ? <PreviewTimeBar data={data} progress={preview} /> : <AnswersTimeBar data={data} />}
      hud={<AnswersHud data={data} />}
      wideHud
      fitContent
    >
      {submittedBy && (
        <p className="text-center text-sm font-medium text-scene-fg-muted lg:text-stage-label">
          {t("game:submittedBy", { name: submittedBy })}
        </p>
      )}
      {/* Native disabled controls also work in Chrome 100, which lacks inert. */}
      <fieldset
        disabled
        className="contents [&_button:disabled]:cursor-default"
        ref={stage => {
          // Markdown links are not form controls and would still take focus.
          stage?.querySelectorAll("a[href]").forEach(link => link.removeAttribute("href"))
        }}
        onClickCapture={event => event.stopPropagation()}
      >
        {answerArea}
      </fieldset>
    </QuestionStage>
  )
}

export default Answers
