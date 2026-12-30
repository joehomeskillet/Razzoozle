import type { QuestionType } from "@razzoozle/common/types/game"
import {
  BarChart3,
  Blocks,
  Calculator,
  CircleDot,
  Keyboard,
  Languages,
  ListChecks,
  ListOrdered,
  TextCursorInput,
  Link2,
  MapPin,
  SlidersHorizontal,
  ToggleLeft,
  BookOpen,
  Cloud,
  Lightbulb,
  Gauge,
  GraduationCap,
  type LucideIcon,
} from "lucide-react"

export type QuestionTypeKey = QuestionType | "vokabelliste"

export interface QuestionTypeMeta {
  id: QuestionTypeKey
  icon: LucideIcon
  labelKey: string
  descKey: string
  requiresKlassen?: boolean
  isPseudoType?: boolean
}

export const TYPE_META: readonly QuestionTypeMeta[] = [
  {
    id: "choice",
    icon: CircleDot,
    labelKey: "quizz:type.choice",
    descKey: "quizz:type.choiceDesc",
  },
  {
    id: "boolean",
    icon: ToggleLeft,
    labelKey: "quizz:type.boolean",
    descKey: "quizz:type.booleanDesc",
  },
  {
    id: "multiple-select",
    icon: ListChecks,
    labelKey: "quizz:type.multipleSelect",
    descKey: "quizz:type.multipleSelectDesc",
  },
  {
    id: "poll",
    icon: BarChart3,
    labelKey: "quizz:type.poll",
    descKey: "quizz:type.pollDesc",
  },
  {
    id: "word-cloud",
    icon: Cloud,
    labelKey: "quizz:type.wordCloud",
    descKey: "quizz:type.wordCloudDesc",
  },
  {
    id: "brainstorm",
    icon: Lightbulb,
    labelKey: "quizz:type.brainstorm",
    descKey: "quizz:type.brainstormDesc",
  },
  {
    id: "confidence",
    icon: Gauge,
    labelKey: "quizz:type.confidence",
    descKey: "quizz:type.confidenceDesc",
  },
  {
    id: "micro-lesson",
    icon: GraduationCap,
    labelKey: "quizz:type.microLesson",
    descKey: "quizz:type.microLessonDesc",
  },
  {
    id: "slider",
    icon: SlidersHorizontal,
    labelKey: "quizz:type.slider",
    descKey: "quizz:type.sliderDesc",
  },
  {
    id: "mathematik",
    icon: Calculator,
    labelKey: "quizz:type.mathematik",
    descKey: "quizz:type.mathematikDesc",
    requiresKlassen: true,
  },
  {
    id: "type-answer",
    icon: Keyboard,
    labelKey: "quizz:type.typeAnswer",
    descKey: "quizz:type.typeAnswerDesc",
  },
  {
    id: "fill-blank",
    icon: TextCursorInput,
    labelKey: "quizz:type.fillBlank",
    descKey: "quizz:type.fillBlankDesc",
  },
  {
    id: "sentence-builder",
    icon: Blocks,
    labelKey: "quizz:type.sentenceBuilder",
    descKey: "quizz:type.sentenceBuilderDesc",
  },
  {
    id: "wortarten",
    icon: Languages,
    labelKey: "quizz:type.wortarten",
    descKey: "quizz:type.wortartenDesc",
    requiresKlassen: true,
  },
  {
    id: "vokabelliste",
    icon: BookOpen,
    labelKey: "quizz:type.vokabelliste",
    descKey: "quizz:type.vokabellisteDesc",
    requiresKlassen: true,
    isPseudoType: true,
  },
  {
    id: "sequencing",
    icon: ListOrdered,
    labelKey: "quizz:type.sequencing",
    descKey: "quizz:type.sequencingDesc",
  },
  {
    id: "matching",
    icon: Link2,
    labelKey: "quizz:type.matching",
    descKey: "quizz:type.matchingDesc",
  },
  {
    id: "drop-pin",
    icon: MapPin,
    labelKey: "quizz:type.dropPin",
    descKey: "quizz:type.dropPinDesc",
  },
] as const

export const TYPE_META_BY_ID = Object.fromEntries(
  TYPE_META.map((meta) => [meta.id, meta]),
) as Record<QuestionTypeKey, QuestionTypeMeta>

export const TYPE_GROUPS = [
  [{ id: "common", types: ["choice", "multiple-select", "boolean", "type-answer", "slider"] }],
  [
    { id: "arrange", types: ["matching", "sequencing", "drop-pin"] },
    { id: "language", types: ["fill-blank", "sentence-builder", "wortarten", "vokabelliste", "mathematik"] },
  ],
  [{ id: "collect", types: ["poll", "word-cloud", "brainstorm", "confidence", "micro-lesson"] }],
] satisfies readonly (readonly { id: string; types: readonly QuestionTypeKey[] }[])[]
