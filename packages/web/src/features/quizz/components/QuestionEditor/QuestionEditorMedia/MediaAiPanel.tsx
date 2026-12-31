import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import type { useMediaGeneration } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/useMediaGeneration"
import { Sparkles, Wand2 } from "lucide-react"
import { useTranslation } from "react-i18next"

interface MediaAiPanelProps {
  generation: ReturnType<typeof useMediaGeneration>
}

/** Describes a picture and has it generated. */
const MediaAiPanel = ({
  generation: { aiPrompt, setAiPrompt, enhancedPrompt, enhancing, generating, busy, handleEnhance, handleGenerate },
}: MediaAiPanelProps) => {
  const { t } = useTranslation("quizz")

  return (
    <div className="flex flex-col items-start gap-3">
      <Input
        className="w-full"
        aria-label={t("quizz:question.media.aiPromptPlaceholder")}
        placeholder={t("quizz:question.media.aiPromptPlaceholder")}
        value={aiPrompt}
        onChange={(event) => setAiPrompt(event.target.value)}
        disabled={generating}
      />

      {/* Show the suggested rewrite alongside the author's input. */}
      {enhancedPrompt !== null && (
        <div className="w-full rounded-lg border-2 border-hairline bg-surface-2 p-2.75">
          <p className="text-sm font-medium text-ink-muted">{t("quizz:question.media.rawLabel")}</p>
          <p className="mb-2 text-sm text-ink-muted">{aiPrompt}</p>
          <p className="text-sm font-medium text-ink-muted">{t("quizz:question.media.enhancedLabel")}</p>
          <p className="text-sm text-ink">{enhancedPrompt}</p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={handleEnhance} disabled={busy || !aiPrompt.trim()}>
          {enhancing ? <Loader className="size-5" /> : <Wand2 aria-hidden />}
          <p>{t(enhancing ? "quizz:question.media.enhancing" : "quizz:question.media.enhanceButton")}</p>
        </Button>
        <Button variant="secondary" size="sm" onClick={handleGenerate} disabled={busy || !aiPrompt.trim()}>
          {generating ? <Loader className="size-5" /> : <Sparkles aria-hidden />}
          <p>{t("quizz:question.media.generate")}</p>
        </Button>
      </div>
    </div>
  )
}

export default MediaAiPanel
