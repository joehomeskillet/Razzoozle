import { MEDIA_TYPES } from "@razzoozle/common/constants"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { QuestionStage, useStageBoard } from "@razzoozle/web/features/game/components/stage/QuestionStage"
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
import { stageQuestionSize, stageTextLines, stageWordsFit } from "@razzoozle/web/features/game/utils/answers"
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
  const beamertafel = useStageBoard()
  const tiles = isChoiceLike || type === "multiple-select" || type === "confidence"
  const panel = beamertafel && !tiles
  const options = isWortarten || isFillBlank || isMatching || type === "sentence-builder" || type === "sequencing"
  const prompt = !panel ? null
    : type === "type-answer" ? t("game:stage.typeAnswer")
    : type === "mathematik" ? t("game:stage.typeNumber")
    : type === "word-cloud" ? t("game:stage.typeWord")
    : type === "brainstorm" ? t("game:stage.typeIdea")
    : null
  const example = (type === "word-cloud" || type === "brainstorm") && answers?.find(text => text && text.length <= 30 && !text.includes("\n"))
  const largeTiles = !stageQuestionSize(question, Boolean(media))
  const byline = submittedBy && t("game:submittedBy", { name: submittedBy })

  // Keep the authored tile order and the supplied shuffle for word and item banks.
  const answerArea = prompt ? (
    <div className="my-auto">
      <p className="text-stage-question leading-tight font-bold">{prompt}</p>
      {example && <p className="mt-3 text-stage-label font-medium">{t("game:examples")} · {example}</p>}
    </div>
  ) : isChoiceLike ? (
    <ChoiceGrid answers={answers} stage={beamertafel} large={largeTiles} />
  ) : type === "multiple-select" ? (
    <MultiSelectGrid answers={answers ?? []} stage={beamertafel} large={largeTiles} />
  ) : isSlider ? (
    <SliderInput min={min} max={max} unit={unit} stage={panel} />
  ) : isWortarten ? (
    <WortartenPicker sentence={sentence} tokens={tokens} posSet={data.posSet} disabledTokens={data.disabledTokens} stage={panel} />
  ) : type === "sentence-builder" ? (
    <SentenceBuilderBoard chunks={shuffledChunks ?? []} stage={panel} />
  ) : type === "sequencing" ? (
    <SequencingBoard items={shuffledItems ?? []} stage={panel} />
  ) : isFillBlank ? (
    <SlotDropdownBoard slotOptions={slotOptions} segments={segments} stageSeed={panel ? question : undefined} />
  ) : isMatching ? (
    <SlotDropdownBoard
      slotOptions={matchItems.map(item => item.options)}
      labels={matchItems.map(item => item.label)}
      i18nPrefix="matching"
      stageSeed={panel ? question : undefined}
    />
  ) : type === "confidence" ? (
    <ConfidenceSelector stage={beamertafel} large={largeTiles} />
  ) : type === "word-cloud" ? (
    <WordCloudDisplay words={answers?.map(text => ({ text, count: 0 })) ?? []} examples stage={panel} />
  ) : type === "brainstorm" ? (
    <BrainstormBoard ideas={answers?.map((text, i) => ({ id: String(i), text, upvotes: 0 })) ?? []} examples stage={panel} />
  ) : isMicroLesson ? (
    <MicroLessonViewer
      className="mb-2"
      stage={panel}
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
      beamertafel={beamertafel}
      tiles={tiles}
      confidence={type === "confidence"}
      panel={!panel ? undefined : options ? "options" : type === "drop-pin" && media?.type === MEDIA_TYPES.IMAGE ? "map" : "light"}
      byline={byline}
      instruction={beamertafel && type === "multiple-select" && t("quizz:multipleSelect.selectHint")}
      answers={answers}
      board={board}
      timeBar={preview ? <PreviewTimeBar data={data} progress={preview} inHeader={beamertafel} /> : <AnswersTimeBar data={data} inHeader={beamertafel} />}
      hud={beamertafel ? undefined : <AnswersHud data={data} />}
      wideHud
      fitContent
    >
      {!beamertafel && byline && (
        <p className="text-center text-sm font-medium text-scene-fg-muted lg:text-stage-label">
          {byline}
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
      {panel && options && <p hidden className="my-auto px-(--stage-pad) text-stage-value font-bold">{t("game:stage.allWordsOnPhone")}</p>}
    </QuestionStage>
  )
}

export default Answers
