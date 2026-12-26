import { AI_PROVIDER_OFF, EVENTS } from "@razzoozle/common/constants"
import type {
  AIImageProviderConfig,
  AIProviderPublic,
  AISettings,
  AISettingsPublic,
  AITestResult,
} from "@razzoozle/common/types/ai"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import Button from "@razzoozle/web/components/Button"
import { useNavigate } from "@tanstack/react-router"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import TextProviderSection from "./TextProviderSection"
import ImageSection from "./ImageSection"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import QuizGenSection from "./QuizGenSection"
import { useAckQueue } from "../useAckQueue"

// Serialize only the user-editable fields so the dirty snapshot excludes
// server-only state (e.g. `keyConfigured`) and provider ordering noise.
const savableForm = (s: AISettingsPublic) => ({
  text: {
    activeProvider: s.text.activeProvider,
    providers: s.text.providers.map((p) => ({
      id: p.id,
      label: p.label,
      kind: p.kind,
      baseUrl: p.baseUrl,
      model: p.model,
      temperature: p.temperature,
    })),
  },
  image: JSON.parse(JSON.stringify(s.image)),
})

// Refusals of a quiz write that say nothing about its content. After a storage
// error the quiz may even be saved.
const NOT_A_QUIZ_MISTAKE = [
  "errors:quizz.storageFailed",
  "errors:quizz.failedToSave",
  "errors:quizz.notFound",
  "errors:quizz.conflict",
]

const isQuizMistake = (error: string) =>
  error.startsWith("errors:quizz.") && !NOT_A_QUIZ_MISTAKE.includes(error)

const ConfigAI = ({ onConfigureProfile }: { onConfigureProfile?: () => void }) => {
  const quizOnly = Boolean(onConfigureProfile)
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation()
  const navigate = useNavigate()
  // Shared with the import and the editor, whose replies use the same events.
  const { enqueue } = useAckQueue(EVENTS.QUIZZ.ERROR)
  const [settings, setSettings] = useState<AISettingsPublic | null>(null)
  const [personalKeys, setPersonalKeys] = useState<Record<string, boolean>>({})
  const [keyInput, setKeyInput] = useState("")
  const [testing, setTesting] = useState(false)
  const [lastTest, setLastTest] = useState<"ok" | "failed" | null>(null)
  const [lastTestMessage, setLastTestMessage] = useState<string | null>(null)
  const [topic, setTopic] = useState("")
  const [count, setCount] = useState(5)
  const [generating, setGenerating] = useState(false)
  const [generated, setGenerated] = useState(false)
  const generation = useRef<{ id: string; received: boolean } | null>(null)
  // JSON snapshot of the last server-confirmed savable form. Null until the
  // first SETTINGS event arrives — used to compute the Save button's dirty
  // state without coupling to React effect order.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  useEffect(() => {
    socket.emit(EVENTS.AI.GET_SETTINGS)
    if (quizOnly) socket.emit(EVENTS.USER.GET_AI_KEY_STATUS)
  }, [socket, quizOnly])

  useEvent(EVENTS.USER.AI_KEY_STATUS, setPersonalKeys)

  useEffect(() => () => { generation.current = null }, [socket])

  useEffect(() => {
    if (!isConnected && generation.current) {
      generation.current = null
      setGenerating(false)
      toast.error(t("errors:connection.interrupted"))
    }
  }, [isConnected, t])

  useEffect(() => {
    setKeyInput("")
    setLastTest(null)
    setLastTestMessage(null)
  }, [settings?.text.activeProvider])

  useEvent(
    EVENTS.AI.SETTINGS,
    useCallback((s: AISettingsPublic) => {
      setSettings(s)
      // Seed the dirty baseline on first load; a subsequent server push
      // treats the incoming state as the new truth (no in-flight edits).
      setSavedSnapshot((prev) => prev ?? JSON.stringify(savableForm(s)))
    }, []),
  )

  useEvent(
    EVENTS.AI.TEST_RESULT,
    useCallback(
      (result: AITestResult) => {
        setTesting(false)
        setLastTest(result.ok ? "ok" : "failed")
        setLastTestMessage(t(result.message, { defaultValue: result.message }))
        if (result.ok) {
          toast.success(t(result.message, { defaultValue: result.message }))
        } else {
          toast.error(t(result.message, { defaultValue: result.message }))
        }
      },
      [t],
    ),
  )

  useEvent(
    EVENTS.AI.SET_SETTINGS_SUCCESS,
    useCallback(() => {
      // Pin the just-saved snapshot so the Save button disables until the
      // next edit. settingsRef reads the latest settings without making the
      // listener depend on `settings` (which would re-subscribe on every
      // keystroke).
      const current = settingsRef.current
      if (current) {
        setSavedSnapshot(JSON.stringify(savableForm(current)))
      }
      toast.success(t("manager:ai.saved"))
    }, [t]),
  )

  useEvent(EVENTS.AI.QUIZ_GENERATED, ({ quizz, requestId }) => {
    const current = generation.current
    if (!socket.connected || !current || current.received || current.id !== requestId) return
    current.received = true
    const finish = () => {
      if (generation.current !== current) return
      generation.current = null
      setGenerating(false)
    }
    const openDraft = (notify: () => void) => {
      void import("@razzoozle/web/features/quizz/components/QuizzEditorShell")
        .then(({ stageGeneratedQuizDraft }) => {
          if (generation.current !== current || !socket.connected) return
          const aiQuizDraftKey = stageGeneratedQuizDraft(quizz)
          notify()
          return navigate({ to: "/manager/quizz", state: { aiQuizDraftKey } })
        })
        .catch(() => {
          if (generation.current === current) toast.error(t("quizz:editor.loadError"))
        })
        .finally(finish)
    }

    if (quizz.questions.some((question) => question.type === "choice" && !question.solutions?.length)) {
      openDraft(() => toast.success(t("manager:ai.generate.quizDraft")))
      return
    }
    enqueue(
      [
        {
          // Never repeated: no requestId, see saveImport.
          send: ({ complete }) => {
            if (generation.current === current) socket.emit(EVENTS.QUIZZ.SAVE, quizz)
            else complete(null)
          },
          replies: { [EVENTS.QUIZZ.SAVE_SUCCESS]: () => true },
        },
      ],
      ({ error }) => {
        if (generation.current !== current) return
        if (error && isQuizMistake(error)) {
          openDraft(() => toast.error(t(error)))
          return
        }
        finish()
        if (error) {
          toast.error(t(error))
          return
        }
        setGenerated(true)
        toast.success(t("manager:ai.generate.quizCreated"))
      },
    )
  })

  useEvent(
    EVENTS.AI.ERROR,
    useCallback(
      (message: string, requestId?: string) => {
        if (requestId !== undefined) {
          const current = generation.current
          if (!current || current.received || current.id !== requestId) return
          generation.current = null
          setGenerating(false)
        } else {
          setTesting(false)
        }
        const key = message.startsWith("errors:ai.saveFailed:")
          ? "errors:ai.saveFailed"
          : message
        toast.error(t(key))
      },
      [t],
    ),
  )

  const setActiveProvider = (activeProvider: string) => {
    setSettings((current) =>
      current
        ? { ...current, text: { ...current.text, activeProvider } }
        : current,
    )
  }

  const updateTextProvider = (
    providerId: string,
    updates: Partial<Pick<AIProviderPublic, "baseUrl" | "model" | "temperature">>,
  ) => {
    setSettings((current) =>
      current
        ? {
            ...current,
            text: {
              ...current.text,
              providers: current.text.providers.map((provider) =>
                provider.id === providerId
                  ? { ...provider, ...updates }
                  : provider,
              ),
            },
          }
        : current,
    )
  }

  const updateImageProvider = (
    providerId: string,
    updates: Partial<Pick<AIImageProviderConfig, "resolution">>,
  ) => {
    setSettings((current) =>
      current
        ? {
            ...current,
            image: {
              ...current.image,
              providers: current.image.providers.map((provider) =>
                provider.id === providerId
                  ? { ...provider, ...updates }
                  : provider,
              ),
            },
          }
        : current,
    )
  }

  const saveSettings = () => {
    if (!settings) {
      return
    }

    const payload: AISettings = {
      text: {
        activeProvider: settings.text.activeProvider,
        providers: settings.text.providers.map(
          ({ id, label, kind, baseUrl, model, temperature }) => ({
            id,
            label,
            kind,
            baseUrl,
            model,
            // WP-10 — carry the per-provider temperature, else the slider
            // appears to work but never persists.
            temperature,
          }),
        ),
      },
      image: settings.image,
    }

    socket.emit(EVENTS.AI.SET_SETTINGS, payload)
  }

  // Save button reflects a dirty diff against the last server-confirmed
  // snapshot. No snapshot yet → treat as clean (the initial GET_SETTINGS is
  // still in flight; Save stays disabled until the user actually edits).
  const isDirty = useMemo(() => {
    if (!settings || savedSnapshot === null) {
      return false
    }
    return JSON.stringify(savableForm(settings)) !== savedSnapshot
  }, [settings, savedSnapshot])

  const saveKey = (providerId: string) => {
    socket.emit(EVENTS.AI.SET_KEY, { providerId, key: keyInput })
    setKeyInput("")
    // ponytail: no server ack for key save
    toast.success(t("manager:ai.keySaved"))
  }

  const clearKey = (providerId: string) => {
    socket.emit(EVENTS.AI.SET_KEY, { providerId, key: "" })
    setKeyInput("")
    // ponytail: no server ack for key save
    toast.success(t("manager:ai.keyCleared"))
  }

  const testProvider = () => {
    setLastTest(null)
    setLastTestMessage(null)
    setTesting(true)
    socket.emit(EVENTS.AI.TEST_PROVIDER, {})
  }

  const generateQuiz = () => {
    const trimmedTopic = topic.trim()

    if (!trimmedTopic || generation.current) return
    if (!socket.connected) {
      toast.error(t("errors:connection.offline"))
      return
    }

    const requestId = crypto.getRandomValues(new Uint32Array(4)).join("-")
    generation.current = { id: requestId, received: false }
    setGenerated(false)
    setGenerating(true)
    socket.emit(EVENTS.AI.GENERATE_QUIZ, {
      topic: trimmedTopic,
      count,
      requestId,
    })
  }

  if (settings === null) {
    if (onConfigureProfile) return <p role="status">{t("common:loading")}</p>
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <PageHeader
          title={t("manager:ai.title")}
          subtitle={t("manager:ai.intro")}
        />
        <p role="status" className="text-sm text-ink-subtle">
          {t("common:loading")}
        </p>
      </div>
    )
  }

  const selectedProvider =
    settings.text.activeProvider === AI_PROVIDER_OFF
      ? undefined
      : settings.text.providers.find(
          (provider) => provider.id === settings.text.activeProvider,
        )

  // A provider needs no API key only when it targets a local host — mirror the
  // server's isLocalBaseUrl rule (localhost / 127.0.0.1 / host.docker.internal)
  // rather than matching the provider id, so the badge + hint stay in sync with
  // server behavior even if the 'local' provider is repointed at a remote host.
  const isLocalProvider =
    selectedProvider?.kind === "openai-compatible" &&
    (() => {
      try {
        return ["localhost", "127.0.0.1", "host.docker.internal"].includes(
          new URL(selectedProvider.baseUrl ?? "").hostname,
        )
      } catch {
        return false
      }
    })()
  const textConfigured = Boolean(
    selectedProvider && (
      selectedProvider.keyConfigured || isLocalProvider ||
      (quizOnly && personalKeys[selectedProvider.id])
    ),
  )
  const quizGenerator = (
    <QuizGenSection
      t={t}
      topic={topic}
      count={count}
      generating={generating}
      generated={generated}
      textConfigured={textConfigured}
      setTopic={setTopic}
      setCount={setCount}
      generateQuiz={generateQuiz}
    />
  )
  const setupNotice = (onConfigure: () => void) => (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-sm text-ink-muted">
        {t(onConfigureProfile && !selectedProvider
          ? "manager:quizz.aiNeedsAdmin"
          : "manager:quizz.aiUnavailable")}
      </p>
      <Button variant="secondary" size="sm" onClick={onConfigure}>
        {t("manager:ai.generate.configure")}
      </Button>
    </div>
  )

  if (onConfigureProfile) {
    return textConfigured ? quizGenerator : setupNotice(onConfigureProfile)
  }

  const textStatus: "off" | "ready" | "error" = !selectedProvider
    ? "off"
    : lastTest === "failed"
      ? "error"
      : textConfigured || lastTest === "ok"
        ? "ready"
        : "off"

  const textStatusBadge = {
    off: {
      label: t("manager:ai.status.off"),
      pill: "bg-surface-3 text-ink-medium",
      dot: "bg-ink-faint",
    },
    ready: {
      label: t("manager:ai.status.ready"),
      pill: "bg-status-online-bg text-status-online-text",
      dot: "bg-state-correct",
    },
    error: {
      label: t("manager:ai.status.error"),
      pill: "bg-status-offline-bg text-status-offline-text",
      dot: "bg-state-wrong",
    },
  }[textStatus]

  return (
    <>
      <div className="mb-4">
        <PageHeader
          title={t("manager:ai.title")}
          subtitle={t("manager:ai.intro")}
        />
      </div>

      <div className="flex flex-1 flex-col gap-4">
        {textConfigured
          ? quizGenerator
          : setupNotice(() => document.getElementById("ai-text-provider")?.focus())}
        {/* ── Text-Provider ───────────────────────────────────────── */}
        <TextProviderSection
          t={t}
          settings={settings}
          selectedProvider={selectedProvider}
          textStatusBadge={textStatusBadge}
          keyInput={keyInput}
          testing={testing}
          lastTest={lastTest}
          lastTestMessage={lastTestMessage}
          setActiveProvider={setActiveProvider}
          updateTextProvider={updateTextProvider}
          setKeyInput={setKeyInput}
          saveKey={saveKey}
          clearKey={clearKey}
          testProvider={testProvider}
        />

        {/* ── Bild-Generierung ────────────────────────────────────── */}
        <ImageSection
          t={t}
          settings={settings}
          updateImageProvider={updateImageProvider}
        />

        {/* ── Quiz-Generierung ────────────────────────────────────── */}
        {!textConfigured && quizGenerator}
      </div>

      {/* ── Sticky save footer ──────────────────────────────────── */}
      <ActionFooterCompact
        instanceId="ai"
        actions={[
          {
            key: "save",
            iconName: "Save",
            intent: "primary",
            testId: "config-ai-save-btn",
            label: t("manager:ai.save"),
            onClick: saveSettings,
            disabled: !isDirty,
          },
        ]}
      />
    </>
  )
}

export default ConfigAI
