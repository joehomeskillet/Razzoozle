import type { QuestionMediaType } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Card from "@razzoozle/web/components/Card"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import {
  Image,
  ImageOff,
  Library,
  Music,
  Sparkles,
  Upload,
  Video,
  Wand2,
} from "lucide-react"
import {
  useId,
  type ChangeEvent,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react"
import { useTranslation } from "react-i18next"

interface MediaEmptyCardProps {
  /** URL typed so far; not attached to the question before a type is chosen. */
  mediaUrl: string
  /** Translation key; set while the typed URL is rejected. */
  urlError?: string
  /** The question cannot be saved without an image. */
  imageRequired: boolean
  urlInputRef: RefObject<HTMLInputElement | null>
  isManager: boolean
  /** A media request is running, possibly for another question. */
  busy: boolean
  uploading: boolean
  generating: boolean
  enhancing: boolean
  aiPrompt: string
  setAiPrompt: Dispatch<SetStateAction<string>>
  enhancedPrompt: string | null
  setPickerOpen: Dispatch<SetStateAction<boolean>>
  handleChangeMedia: (e: ChangeEvent<HTMLInputElement>) => void
  hadnleChangeMediaType: (type: QuestionMediaType) => () => void
  handleUploadClick: () => void
  handleEnhance: () => void
  handleGenerate: () => void
}

const MediaEmptyCard = ({
  mediaUrl,
  urlError,
  imageRequired,
  urlInputRef,
  isManager,
  busy,
  uploading,
  generating,
  enhancing,
  aiPrompt,
  setAiPrompt,
  enhancedPrompt,
  setPickerOpen,
  handleChangeMedia,
  hadnleChangeMediaType,
  handleUploadClick,
  handleEnhance,
  handleGenerate,
}: MediaEmptyCardProps) => {
  const { t } = useTranslation("quizz")
  const urlErrorId = useId()
  const requiredId = useId()
  const description = [urlError && urlErrorId, imageRequired && requiredId].filter(Boolean).join(" ")

  return (
    <Card className="my-auto flex max-h-150 w-full max-w-xl flex-1 flex-col items-center justify-center gap-2 overflow-y-auto rounded-lg border-0 shadow-none">
      <ImageOff className="size-16 stroke-ink-medium" />
      <p className="text-center text-sm text-ink-medium">
        {t("quizz:question.addMediaHint")}
      </p>
      <Input
        ref={urlInputRef}
        data-testid="media-url-input"
        variant="sm"
        className="min-h-11 w-full max-w-md shrink-0"
        placeholder={t("quizz:question.mediaUrlPlaceholder")}
        aria-label={t("quizz:question.mediaUrlPlaceholder")}
        aria-invalid={urlError || imageRequired ? true : undefined}
        aria-describedby={description || undefined}
        value={mediaUrl}
        onChange={handleChangeMedia}
      />
      {urlError ? (
        <p
          id={urlErrorId}
          role="alert"
          className="text-sm font-semibold text-status-offline-text"
        >
          {t(urlError)}
        </p>
      ) : null}
      {imageRequired && (
        <p id={requiredId} className="text-sm text-status-offline-text">
          {t("errors:quizz.dropPinMediaRequired")}
        </p>
      )}
      {!urlError && mediaUrl.trim() && (
        <p role="status" className="text-sm text-[var(--ink-medium)]">
          {t("quizz:question.media.chooseTypeHint")}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant="secondary"
          onClick={hadnleChangeMediaType("image")}
          classNameContent="gap-1.5"
        >
          <Image className="size-6" />
          <p>{t("quizz:question.media.image")}</p>
        </Button>
        <Button
          variant="secondary"
          onClick={hadnleChangeMediaType("video")}
          classNameContent="gap-1.5"
        >
          <Video className="size-6" />
          <p>{t("quizz:question.media.video")}</p>
        </Button>
        <Button
          variant="secondary"
          onClick={hadnleChangeMediaType("audio")}
          classNameContent="gap-1.5"
        >
          <Music className="size-6" />
          <p>{t("quizz:question.media.audio")}</p>
        </Button>
      </div>

      <div className="mt-2 flex w-full max-w-md flex-col items-center gap-2 border-t border-line pt-3">
        <div className="flex w-full flex-wrap justify-center gap-2">
          {/*
            The media-library picker is manager-only: it relies on the
            withAuth-gated MEDIA.LIST event, which never resolves on the
            public /submit page (isManager=false), so hide it entirely there.
          */}
          {isManager && (
            <Button
              id="media-picker-trigger"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={() => setPickerOpen(true)}
              classNameContent="gap-1.5"
            >
              <Library className="size-5" />
              <p>
                {t("manager:mediaPicker.openButton", {
                  defaultValue: "Aus Bibliothek",
                })}
              </p>
            </Button>
          )}
          {/* Public upload — available to everyone on /submit. */}
          <Button
            variant="secondary"
            size="sm"
            className="min-h-11"
            onClick={handleUploadClick}
            disabled={busy}
            classNameContent="gap-1.5"
          >
            {uploading ? (
              <Loader className="size-5 text-ink-muted" />
            ) : (
              <Upload className="size-5" />
            )}
            <p>
              {uploading
                ? t("quizz:question.media.uploading", {
                    defaultValue: "Wird hochgeladen",
                  })
                : t("quizz:question.media.uploadButton", {
                    defaultValue: "Bild hochladen",
                  })}
            </p>
          </Button>
        </div>

        <Input
          variant="sm"
          className="min-h-11 w-full shrink-0"
          placeholder={t("quizz:question.media.aiPromptPlaceholder")}
          aria-label={t("quizz:question.media.aiPromptPlaceholder")}
          value={aiPrompt}
          onChange={(e) => setAiPrompt(e.target.value)}
          disabled={generating}
        />

        {/* A/B preview block: raw input vs. the prompt the server will use. */}
        {enhancedPrompt !== null && (
          <div className="w-full rounded-lg border border-[var(--color-primary)]/30 bg-[var(--color-primary)]/5 p-2 text-left">
            <p className="text-xs font-semibold tracking-wide text-ink-subtle uppercase">
              {t("quizz:question.media.rawLabel", {
                defaultValue: "Deine Eingabe",
              })}
            </p>
            <p className="mb-2 text-sm text-ink-muted">{aiPrompt}</p>
            <p className="text-xs font-semibold tracking-wide text-[var(--color-primary)] uppercase">
              {t("quizz:question.media.enhancedLabel", {
                defaultValue: "So wird generiert",
              })}
            </p>
            <p className="text-sm text-ink">{enhancedPrompt}</p>
          </div>
        )}

        <div className="flex w-full flex-wrap justify-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            className="min-h-11"
            onClick={handleEnhance}
            disabled={busy || !aiPrompt.trim()}
            classNameContent="gap-1.5"
          >
            {enhancing ? (
              <Loader className="size-5 text-ink-muted" />
            ) : (
              <Wand2 className="size-5" />
            )}
            <p>
              {enhancing
                ? t("quizz:question.media.enhancing", {
                    defaultValue: "Wird optimiert",
                  })
                : t("quizz:question.media.enhanceButton", {
                    defaultValue: "Vorschau verbessern",
                  })}
            </p>
          </Button>
          <Button
            size="sm"
            className="min-h-11"
            onClick={handleGenerate}
            disabled={busy || !aiPrompt.trim()}
          >
            <div className="flex items-center gap-1.5">
              {generating ? (
                <Loader className="size-5 text-white" />
              ) : (
                <Sparkles className="size-5" />
              )}
              <p>{t("quizz:question.media.aiGenerate")}</p>
            </div>
          </Button>
        </div>
      </div>
    </Card>
  )
}

export default MediaEmptyCard
