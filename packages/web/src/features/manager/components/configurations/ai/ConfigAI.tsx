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
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useBlocker, useNavigate } from "@tanstack/react-router"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import TextProviderSection from "./TextProviderSection"
import ImageSection from "./ImageSection"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import QuizGenSection from "./QuizGenSection"
import { isLocalTextProvider } from "./helpers"
import { ACK_TIMEOUT_MS, useAckQueue } from "../useAckQueue"

// Use the same fields for the write and its dirty snapshot, excluding key status.
const savableForm = (s: AISettingsPublic): AISettings => ({
  text: {
    activeProvider: s.text.activeProvider,
    providers: s.text.providers.map((p) => ({
      id: p.id,
      label: p.label,
      kind: p.kind,
      baseUrl: p.baseUrl,
      model: p.model,
      // WP-10 — carry the per-provider temperature, else the slider
      // appears to work but never persists.
      temperature: p.temperature,
    })),
  },
  image: s.image,
})

/** Takes over which providers have a key. Edits that are not saved yet stay. */
const withKeyStatus = (current: AISettingsPublic, served: AISettingsPublic): AISettingsPublic => ({
  ...current,
  text: {
    ...current.text,
    providers: current.text.providers.map((provider) => ({
      ...provider,
      keyConfigured:
        served.text.providers.find(({ id }) => id === provider.id)?.keyConfigured ??
        provider.keyConfigured,
    })),
  },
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
  const { t, i18n } = useTranslation(["common", "quizz"])
  const navigate = useNavigate()
  // Shared with the import and the editor, whose replies use the same events.
  const { enqueue } = useAckQueue(EVENTS.QUIZZ.ERROR)
  const [settings, setSettings] = useState<AISettingsPublic | null>(null)
  const [personalKeys, setPersonalKeys] = useState<Record<string, boolean>>({})
  /** Typed keys by provider, each kept until the server has stored it. */
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({})
  /** The provider whose key waits for the server. */
  const [savingKeyFor, setSavingKeyFor] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [lastTest, setLastTest] = useState<"ok" | "failed" | null>(null)
  const [lastTestMessage, setLastTestMessage] = useState<string | null>(null)
  const pendingTest = useRef<"pending" | "stale" | null>(null)
  const testToast = useRef<string>(undefined)
  const [topic, setTopic] = useState("")
  const [count, setCount] = useState(5)
  const [generating, setGenerating] = useState(false)
  const [generatedQuizId, setGeneratedQuizId] = useState<string | null>(null)
  const generation = useRef<{ id: string; language: string; received: boolean } | null>(null)
  // JSON snapshot of the last server-confirmed savable form. Null until the
  // first SETTINGS event arrives — used to compute the Save button's dirty
  // state without coupling to React effect order.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<"idle" | "pending" | "unconfirmed">("idle")
  const pendingSave = useRef<{ snapshot: string } | null>(null)

  useEffect(() => {
    socket.emit(EVENTS.AI.GET_SETTINGS)
    if (quizOnly) socket.emit(EVENTS.USER.GET_AI_KEY_STATUS)
  }, [socket, quizOnly])

  useEvent(EVENTS.USER.AI_KEY_STATUS, setPersonalKeys)

  useEffect(() => () => {
    generation.current = null
    pendingSave.current = null
  }, [socket])

  useEffect(() => {
    if (isConnected) return
    pendingTest.current = null
    setTesting(false)
    if (generation.current) {
      generation.current = null
      setGenerating(false)
      toast.error(t("errors:connection.interrupted"))
    }
  }, [isConnected, t])

  const invalidateTest = () => {
    if (pendingTest.current) pendingTest.current = "stale"
    setLastTest(null)
    setLastTestMessage(null)
    if (testToast.current) {
      toast.remove(testToast.current)
      testToast.current = undefined
    }
  }

  useEvent(
    EVENTS.AI.SETTINGS,
    useCallback((s: AISettingsPublic) => {
      // This event also arrives after key changes. Only the save acknowledgement
      // may replace an already loaded form.
      setSettings((current) => (current ? withKeyStatus(current, s) : s))
      // Seed the dirty baseline on first load.
      setSavedSnapshot((prev) => prev ?? JSON.stringify(savableForm(s)))
    }, []),
  )

  useEvent(
    EVENTS.AI.TEST_RESULT,
    useCallback(
      (result: AITestResult) => {
        const request = pendingTest.current
        pendingTest.current = null
        setTesting(false)
        if (request !== "pending") return
        setLastTest(result.ok ? "ok" : "failed")
        const message = t(result.message, { defaultValue: result.message })
        setLastTestMessage(message)
        if (result.ok) {
          testToast.current = toast.success(message)
        } else {
          toast.error(message)
        }
      },
      [t],
    ),
  )

  useEvent(EVENTS.AI.QUIZ_GENERATED, ({ quizz: generatedQuiz, requestId }) => {
    const current = generation.current
    if (!socket.connected || !current || current.received || current.id !== requestId) return
    current.received = true
    const quizz = {
      ...generatedQuiz,
      questions: generatedQuiz.questions.map((question) => question.type === "boolean" ? {
        ...question,
        answers: [
          t("quizz:boolean.true", { lng: current.language }),
          t("quizz:boolean.false", { lng: current.language }),
        ],
      } : question),
    }
    const finish = () => {
      if (generation.current !== current) return
      generation.current = null
      setGenerating(false)
    }
    const openDraft = (notify: () => void) => {
      void import("@razzoozle/web/features/quizz/drafts")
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
    let savedQuizId: string | null = null
    enqueue(
      [
        {
          // Never repeated, so no requestId: no place in the server's replay cache.
          send: ({ complete }) => {
            if (generation.current === current) socket.emit(EVENTS.QUIZZ.SAVE, quizz)
            else complete(null)
          },
          replies: {
            [EVENTS.QUIZZ.SAVE_SUCCESS]: (reply) => {
              savedQuizId = reply?.id || null
              return true
            },
          },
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
        setGeneratedQuizId(savedQuizId)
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
    invalidateTest()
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
    invalidateTest()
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
    invalidateTest()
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

  const isDirty = useMemo(() => {
    if (saveState === "unconfirmed") return true
    if (!settings || savedSnapshot === null) return false
    return JSON.stringify(savableForm(settings)) !== savedSnapshot
  }, [saveState, settings, savedSnapshot])
  const hasUnsavedChanges = !quizOnly && (isDirty || Object.values(keyInputs).some(Boolean))
  const leaveBlocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      hasUnsavedChanges && current.pathname !== next.pathname && useManagerStore.getState().token !== null,
    enableBeforeUnload: hasUnsavedChanges,
    withResolver: true,
  })

  const saveSettings = () => {
    if (!settings || !isDirty || pendingSave.current) return
    if (!socket.connected) {
      toast.error(t("errors:connection.offline"))
      return
    }

    const payload = savableForm(settings)
    const request = { snapshot: JSON.stringify(payload) }
    pendingSave.current = request
    setSaveState("pending")
    socket.timeout(ACK_TIMEOUT_MS).emit(EVENTS.AI.SET_SETTINGS, payload, (error, saved) => {
      if (pendingSave.current !== request) return
      pendingSave.current = null
      if (error) {
        setSaveState("unconfirmed")
        toast.error(t(socket.connected ? "errors:connection.timeout" : "errors:connection.interrupted"))
        return
      }
      // On refusal the server gives the reason in ai:error.
      setSaveState(saved ? "idle" : saveState)
      if (!saved) return
      setSavedSnapshot(JSON.stringify(savableForm(saved)))
      setSettings((current) => current && JSON.stringify(savableForm(current)) !== request.snapshot
        ? withKeyStatus(current, saved)
        : saved)
      toast.success(t("manager:ai.saved"))
    })
  }

  // The typed key stays in the field until the server has stored it.
  const sendKey = (providerId: string, key: string, done: string) => {
    if (!socket.connected) {
      toast.error(t("errors:connection.offline"))
      return
    }

    invalidateTest()
    const typed = keyInputs[providerId]
    setSavingKeyFor(providerId)
    socket
      .timeout(ACK_TIMEOUT_MS)
      .emit(EVENTS.AI.SET_KEY, { providerId, key }, (error, saved) => {
        setSavingKeyFor((current) => (current === providerId ? null : current))
        if (error) {
          toast.error(
            t(socket.connected ? "errors:connection.timeout" : "errors:connection.interrupted"),
          )
          return
        }
        // ai:error has already given the reason.
        if (!saved) return
        // By now the field may hold a newer key.
        setKeyInputs((current) =>
          current[providerId] === typed ? { ...current, [providerId]: "" } : current)
        toast.success(done)
      })
  }

  const saveKey = (providerId: string) =>
    sendKey(providerId, keyInputs[providerId] ?? "", t("manager:ai.keySaved"))

  const clearKey = (providerId: string) =>
    sendKey(providerId, "", t("manager:ai.keyCleared"))

  const keyInput = settings ? keyInputs[settings.text.activeProvider] ?? "" : ""
  const savingKey = savingKeyFor !== null && savingKeyFor === settings?.text.activeProvider
  const testNeedsSave = isDirty || saveState === "pending" || Boolean(keyInput)
  const testProvider = () => {
    if (testNeedsSave || pendingSave.current || pendingTest.current || savingKey || !socket.connected) return
    invalidateTest()
    pendingTest.current = "pending"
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
    const language = i18n.resolvedLanguage ?? i18n.language
    generation.current = { id: requestId, language, received: false }
    setGeneratedQuizId(null)
    setGenerating(true)
    socket.emit(EVENTS.AI.GENERATE_QUIZ, {
      topic: trimmedTopic,
      count,
      language,
      requestId,
    })
  }

  const header = (
    <PageHeader title={t("manager:tabs.ki")} note={t("manager:ai.intro")} />
  )

  if (settings === null) {
    if (onConfigureProfile) return <p role="status">{t("common:loading")}</p>
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        {header}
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

  const textConfigured = Boolean(
    selectedProvider && (
      selectedProvider.keyConfigured || isLocalTextProvider(selectedProvider) ||
      (quizOnly && personalKeys[selectedProvider.id])
    ),
  )
  const quizGenerator = (
    <QuizGenSection
      t={t}
      topic={topic}
      count={count}
      generating={generating}
      generatedQuizId={generatedQuizId}
      textConfigured={textConfigured}
      setTopic={setTopic}
      setCount={setCount}
      generateQuiz={generateQuiz}
      bare={quizOnly}
    />
  )
  const setupNotice = (onConfigure?: () => void) => (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-sm text-ink-muted">
        {t(onConfigureProfile && !selectedProvider
          ? "manager:quizz.aiNeedsAdmin"
          : "manager:quizz.aiUnavailable")}
      </p>
      {onConfigure && (
        <Button variant="secondary" size="sm" onClick={onConfigure}>
          {t("manager:ai.generate.configure")}
        </Button>
      )}
    </div>
  )

  if (onConfigureProfile) {
    // Without an active provider the profile offers a teacher nothing to set up.
    return textConfigured
      ? quizGenerator
      : setupNotice(selectedProvider && onConfigureProfile)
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
      <div className="mb-4">{header}</div>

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
          savingKey={savingKey}
          testNeedsSave={testNeedsSave}
          testing={testing}
          lastTest={lastTest}
          lastTestMessage={lastTestMessage}
          setActiveProvider={setActiveProvider}
          updateTextProvider={updateTextProvider}
          setKeyInput={(key) => {
            invalidateTest()
            setKeyInputs((current) => ({ ...current, [settings.text.activeProvider]: key }))
          }}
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
            disabled: !isDirty || saveState === "pending",
            disabledReason: t(saveState === "pending" ? "manager:reasons.busy" : "manager:reasons.noChanges"),
          },
        ]}
      />
      <AlertDialog
        open={leaveBlocker.status === "blocked"}
        onOpenChange={(open) => { if (!open) leaveBlocker.reset?.() }}
        title={t("manager:editor.leaveTitle")}
        description={t("manager:editor.leaveDescription")}
        confirmLabel={t("manager:editor.discard")}
        onConfirm={() => leaveBlocker.proceed?.()}
      />
    </>
  )
}

export default ConfigAI
