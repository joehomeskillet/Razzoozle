import { EVENTS } from "@razzoozle/common/constants"
import type { AIProviderConfig } from "@razzoozle/common/types/ai"
import {
  hasMinPasswordLength,
  PASSWORD_MIN_LENGTH,
} from "@razzoozle/common/validators/auth"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import { fetchWithAuth } from "@razzoozle/web/lib/api"
import { providerStatusClass } from "@razzoozle/web/features/manager/components/configurations/ai/helpers"
import {
  EmptyState,
  SectionCard,
  SubGroup,
} from "@razzoozle/web/features/manager/components/console"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import { CheckCircle2, KeyRound, Lock, Trash2, XCircle } from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

type KeyReply = { status: Record<string, boolean> } | { error: string }
type KeyRequest =
  | [typeof EVENTS.USER.GET_AI_KEY_STATUS]
  | [typeof EVENTS.USER.SET_AI_KEY, { providerId: string; key: string }]
  | [typeof EVENTS.USER.DELETE_AI_KEY, { providerId: string }]

function requestKeyStatus(socket: ReturnType<typeof useSocket>["socket"], ...request: KeyRequest) {
  const transport = socket.timeout(10_000)
  // These existing events support optional Socket.IO acknowledgements in the profile.
  const emit = transport.emitWithAck.bind(transport) as (...args: KeyRequest) => Promise<KeyReply>
  return emit(...request).catch((): KeyReply => ({ error: "errors:ai.userKeyOperationFailed" }))
}

// The user's OWN external AI provider keys (never the instance-wide admin
// config — see ConfigAI for that). require_user server-side: a user can only
// ever read/set/delete their own keys. The server NEVER echoes a stored key
// back — status is a plain boolean per provider.
const ConfigProfile = () => {
  const { t, i18n } = useTranslation()
  const { socket, isConnected } = useSocket()
  const { username } = useManagerStore()

  const [providers, setProviders] = useState<AIProviderConfig[] | null>(null)
  const [keyStatus, setKeyStatus] = useState<Record<string, boolean> | null>(null)
  const [keyStatusFailed, setKeyStatusFailed] = useState(false)
  const pendingKeyStatus = useRef<symbol | null>(null)
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({})
  const [keysUnavailable, setKeysUnavailable] = useState(false)
  const keyAvailabilityHintId = useId()
  const [keyChangePending, setKeyChangePending] = useState(false)
  const pendingKeyChange = useRef<symbol | null>(null)

  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [isChangingPassword, setIsChangingPassword] = useState(false)

  useEvent(
    EVENTS.USER.EXTERNAL_PROVIDERS,
    useCallback(
      (data: { providers: AIProviderConfig[] }) =>
        setProviders(data.providers),
      [],
    ),
  )

  const applyKeyReply = useCallback(
    (reply: KeyReply) => {
      if ("status" in reply) {
        setKeyStatus(reply.status)
        setKeysUnavailable(false)
      } else if (reply.error === "errors:ai.userKeysUnavailable") {
        setKeysUnavailable(true)
      } else {
        const fallback = i18n.t("errors:ai.userKeyOperationFailed")
        toast.error(
          reply.error.startsWith("errors:ai.")
            ? i18n.t(reply.error, { defaultValue: fallback })
            : fallback,
        )
      }
    },
    [i18n],
  )

  const loadKeyStatus = useCallback(async () => {
    if (pendingKeyStatus.current) return
    const request = Symbol("key status")
    pendingKeyStatus.current = request

    setKeyStatusFailed(false)
    socket.emit(EVENTS.USER.LIST_EXTERNAL_PROVIDERS)
    const reply = await requestKeyStatus(socket, EVENTS.USER.GET_AI_KEY_STATUS)
    if (pendingKeyStatus.current !== request) return
    pendingKeyStatus.current = null
    if ("status" in reply || reply.error === "errors:ai.userKeysUnavailable") {
      applyKeyReply(reply)
    } else {
      setKeyStatusFailed(true)
    }
  }, [applyKeyReply, socket])

  useEffect(() => {
    setKeyChangePending(false)
    setKeyStatus(null)
    setKeyStatusFailed(false)
    setKeysUnavailable(false)
    if (!isConnected) return

    void loadKeyStatus()
    return () => {
      pendingKeyStatus.current = null
      pendingKeyChange.current = null
    }
  }, [isConnected, loadKeyStatus])

  const keyControlsDisabled =
    !isConnected || keyStatus === null || keysUnavailable || keyChangePending
  const keyControlsDescription = keysUnavailable
    ? keyAvailabilityHintId
    : undefined
  const keyInputFor = (providerId: string) =>
    Object.hasOwn(keyInputs, providerId) ? (keyInputs[providerId] ?? "") : ""

  const changeKey = async (providerId: string, key?: string) => {
    if (key === "" || keyControlsDisabled || pendingKeyChange.current) return
    const request = Symbol("key change")
    pendingKeyChange.current = request
    setKeyChangePending(true)
    const reply = key === undefined
      ? await requestKeyStatus(socket, EVENTS.USER.DELETE_AI_KEY, { providerId })
      : await requestKeyStatus(socket, EVENTS.USER.SET_AI_KEY, { providerId, key })
    if (pendingKeyChange.current !== request) return
    pendingKeyChange.current = null
    setKeyChangePending(false)
    applyKeyReply(reply)
    if ("error" in reply) return

    const configured = key !== undefined
    if (Object.is(reply.status[providerId], true) !== configured) {
      toast.error(t("errors:ai.userKeyOperationFailed"))
    } else if (configured) {
      setKeyInputs((current) => ({ ...current, [providerId]: "" }))
      toast.success(t("manager:profile.aiKeys.saved"))
    } else {
      toast.success(t("manager:profile.aiKeys.removed"))
    }
  }

  const handleChangePassword = async () => {
    if (!currentPassword || !newPassword || !confirmPassword) {
      toast.error(
        t("manager:profile.changePassword.allFieldsRequired"),
      )
      return
    }

    if (!hasMinPasswordLength(newPassword)) {
      toast.error(
        t("manager:users.passwordTooShort"),
      )
      return
    }

    if (newPassword !== confirmPassword) {
      toast.error(
        t("manager:profile.changePassword.mismatch"),
      )
      return
    }

    setIsChangingPassword(true)
    try {
      const response = await fetchWithAuth("/api/profile/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      })

      if (!response.ok) {
        if (response.status === 403) {
          toast.error(
            t("manager:profile.changePassword.wrongCurrent"),
          )
        } else if (response.status === 400) {
          toast.error(
            t("manager:users.passwordTooShort"),
          )
        } else {
          toast.error(
            t("manager:profile.changePassword.failed"),
          )
        }
        return
      }

      toast.success(
        t("manager:profile.changePassword.success"),
      )
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
    } catch {
      toast.error(
        t("manager:profile.changePassword.networkError"),
      )
    } finally {
      setIsChangingPassword(false)
    }
  }

  const handleReset = () => {
    setCurrentPassword("")
    setNewPassword("")
    setConfirmPassword("")
    setKeyInputs({})
  }

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-4">
      <PageHeader
        title={`${t("manager:profile.welcome")}${username ? `, ${username}` : ""}`}
        subtitle={t("manager:profile.intro")}
      />

      <SectionCard
        icon={<Lock className="size-5" aria-hidden />}
        title={t("manager:profile.changePassword.title")}
        description={t("manager:profile.changePassword.description")}
      >
        <div className="space-y-3">
          <div>
            <label
              htmlFor="current-password"
              className="block text-sm font-medium text-[var(--ink-muted)]"
            >
              {t("manager:profile.changePassword.current")}
            </label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              variant="sm"
              value={currentPassword}
              placeholder={t("manager:passwordPlaceholder")}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="mt-1 min-h-11 w-full sm:min-h-0 sm:w-72"
            />
          </div>

          <div>
            <label
              htmlFor="new-password"
              className="block text-sm font-medium text-[var(--ink-muted)]"
            >
              {t("manager:profile.changePassword.new")}
            </label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              variant="sm"
              minLength={PASSWORD_MIN_LENGTH}
              value={newPassword}
              placeholder={t("manager:users.passwordPlaceholder")}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 min-h-11 w-full sm:min-h-0 sm:w-72"
            />
          </div>

          <div>
            <label
              htmlFor="confirm-password"
              className="block text-sm font-medium text-[var(--ink-muted)]"
            >
              {t("manager:profile.changePassword.confirm")}
            </label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              variant="sm"
              minLength={PASSWORD_MIN_LENGTH}
              value={confirmPassword}
              placeholder={t("manager:passwordPlaceholder")}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1 min-h-11 w-full sm:min-h-0 sm:w-72"
            />
          </div>
        </div>
      </SectionCard>

      <SectionCard
        icon={<KeyRound className="size-5" aria-hidden />}
        title={t("manager:profile.aiKeys.title")}
        description={t("manager:profile.aiKeys.description")}
      >
        {keyStatusFailed && (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <p role="alert" className="text-sm text-ink">
              {t("manager:profile.aiKeys.statusLoadFailed")}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!isConnected}
              onClick={loadKeyStatus}
            >
              {t("manager:profile.aiKeys.retryStatus")}
            </Button>
          </div>
        )}
        {keysUnavailable && (
          <p
            id={keyAvailabilityHintId}
            role="status"
            className="mb-3 text-sm text-ink"
          >
            {t("manager:profile.aiKeys.unavailable")}
          </p>
        )}
        {providers === null ? (
          <div className="flex flex-1 items-center justify-center py-8">
            <Loader className="h-16" />
          </div>
        ) : providers.length === 0 ? (
          <EmptyState
            icon={KeyRound}
            headline={t("manager:profile.aiKeys.emptyHeadline")}
            hint={t("manager:profile.aiKeys.empty")}
          />
        ) : (
          <div className="flex flex-col gap-3">
            {providers.map((provider) => {
              const configured = keyStatus?.[provider.id] === true
              const input = keyInputFor(provider.id)

              return (
                <SubGroup key={provider.id} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      {provider.label}
                    </span>
                    <span
                      className={providerStatusClass(configured)}
                      role="img"
                      aria-label={
                        configured
                          ? t("manager:profile.aiKeys.configured")
                          : t("manager:profile.aiKeys.notConfigured")
                      }
                    >
                      <span className="inline-flex items-center gap-1">
                        {configured ? (
                          <CheckCircle2 className="size-3.5" aria-hidden />
                        ) : (
                          <XCircle className="size-3.5" aria-hidden />
                        )}
                        {configured
                          ? t("manager:profile.aiKeys.configured")
                          : t("manager:profile.aiKeys.notConfigured")}
                      </span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor={`profile-ai-key-${provider.id}`}
                      className="sr-only"
                    >
                      {t("manager:profile.aiKeys.inputLabel", { label: provider.label })}
                    </label>
                    <Input
                      id={`profile-ai-key-${provider.id}`}
                      type="password"
                      autoComplete="off"
                      variant="sm"
                      disabled={keyControlsDisabled}
                      aria-describedby={keyControlsDescription}
                      value={input}
                      placeholder={t("manager:ai.apiKeyPlaceholder")}
                      onChange={(event) =>
                        setKeyInputs((current) => ({
                          ...current,
                          [provider.id]: event.target.value,
                        }))
                      }
                      className="min-w-40 flex-1 min-h-11 sm:min-h-0"
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="min-h-11 sm:min-h-0"
                      onClick={() => void changeKey(provider.id, input.trim())}
                      disabled={keyControlsDisabled || !input.trim()}
                      aria-describedby={keyControlsDescription}
                    >
                      {t("manager:ai.saveKey")}
                    </Button>
                    {configured && (
                      <AlertDialog
                        trigger={
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-11 sm:min-h-0"
                            disabled={keyControlsDisabled}
                            aria-describedby={keyControlsDescription}
                          >
                            <Trash2 className="size-4" aria-hidden />
                            {t("manager:profile.aiKeys.remove")}
                          </Button>
                        }
                        title={t("manager:profile.aiKeys.removeConfirmTitle", { label: provider.label })}
                        description={t("manager:profile.aiKeys.removeConfirmDescription", { label: provider.label })}
                        confirmLabel={t("manager:profile.aiKeys.remove")}
                        confirmDisabled={keyControlsDisabled}
                        onConfirm={() => void changeKey(provider.id)}
                      />
                    )}
                  </div>
                </SubGroup>
              )
            })}
          </div>
        )}
      </SectionCard>
      </div>
      {/*
        AF-compact WP-41: replaces inline save button (password change form)
        with the icon-only ActionFooterCompact pattern.
        The shell-local ActionFooterHost portal target sits outside the
        tabpanel scroller so the action bar is always visible.
        instanceId="profile" matches the tab key in
        BUILTIN_TABS (single-instance registry contract AF04).
      */}
      <ActionFooterCompact
        instanceId="profile"
        actions={[
          {
            key: "profile-reset",
            iconName: "Reset",
            intent: "secondary",
            testId: "profile-reset-btn",
            label: t("manager:profile.clearInputs"),
            onClick: handleReset,
          },
          {
            key: "profile-save",
            iconName: "Save",
            intent: "primary",
            testId: "profile-save-btn",
            label: t("manager:profile.changePassword.submit"),
            onClick: handleChangePassword,
            disabled: isChangingPassword || !currentPassword || !newPassword || !confirmPassword,
          },
        ]}
      />
    </>
  )
}

export default ConfigProfile
