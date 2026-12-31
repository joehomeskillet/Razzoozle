import { AI, AI_PROVIDER_OFF } from "@razzoozle/common/constants"
import type {
  AIProviderPublic,
  AISettingsPublic,
} from "@razzoozle/common/types/ai"
import clsx from "clsx"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Select from "@razzoozle/web/components/Select"
import Badge from "@razzoozle/web/components/manager/Badge"
import { SectionCard } from "@razzoozle/web/features/manager/components/console"
import { LabelRow } from "@razzoozle/web/components/ui"
import {
  ShieldAlert,
  ShieldCheck,
  Wand2,
} from "lucide-react"
import type { TFunction } from "i18next"
import { providerPrivacy } from "./helpers"

interface TextProviderSectionProps {
  t: TFunction
  settings: AISettingsPublic
  selectedProvider: AIProviderPublic | undefined
  textStatusBadge: { label: string; pill: string; dot: string }
  keyInput: string
  /** The key of the selected provider waits for the server. */
  savingKey: boolean
  testNeedsSave: boolean
  testing: boolean
  lastTest: "ok" | "failed" | null
  lastTestMessage: string | null
  setActiveProvider: (activeProvider: string) => void
  updateTextProvider: (
    providerId: string,
    updates: Partial<Pick<AIProviderPublic, "baseUrl" | "model" | "temperature">>,
  ) => void
  setKeyInput: (key: string) => void
  saveKey: (providerId: string) => void
  clearKey: (providerId: string) => void
  testProvider: () => void
}

const TextProviderSection = ({
  t,
  settings,
  selectedProvider,
  textStatusBadge,
  keyInput,
  savingKey,
  testNeedsSave,
  testing,
  lastTest,
  lastTestMessage,
  setActiveProvider,
  updateTextProvider,
  setKeyInput,
  saveKey,
  clearKey,
  testProvider,
}: TextProviderSectionProps) => {
  return (
    <SectionCard
      icon={<Wand2 className="size-5" aria-hidden />}
      title={t("manager:ai.text.title")}
      description={t("manager:ai.text.description")}
      actions={
        <Badge className={clsx("gap-1.5 py-1", textStatusBadge.pill)}>
          <span
            className={clsx("size-2", textStatusBadge.dot)}
            aria-hidden
          />
          {textStatusBadge.label}
        </Badge>
      }
    >
      {/* Provider-Auswahl */}
      <LabelRow label={t("manager:ai.provider")} htmlFor="ai-text-provider">
        <Select
          id="ai-text-provider"
          value={settings.text.activeProvider}
          onChange={(event) => setActiveProvider(event.target.value)}
        >
          <option value={AI_PROVIDER_OFF}>{t("manager:ai.off")}</option>
          {settings.text.providers.map((provider) => (
            <option key={provider.id} value={provider.id}>
              {provider.label}
            </option>
          ))}
        </Select>
      </LabelRow>

      {selectedProvider &&
        (() => {
          const privacy = providerPrivacy(selectedProvider)
          const temperature = selectedProvider.temperature ?? AI.TEMP_DEFAULT
          return (
            <>
              {/* Privacy notice */}
              <div
                className={clsx(
                  "flex items-start gap-2 rounded-lg p-3 text-sm",
                  privacy.external
                    ? "bg-status-pending-bg text-status-pending-text outline-1 -outline-offset-1 outline-[var(--status-pending-text)]"
                    : "bg-status-online-bg text-status-online-text outline-1 -outline-offset-1 outline-[var(--status-online-text)]",
                )}
              >
                {privacy.external ? (
                  <ShieldAlert
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden
                  />
                ) : (
                  <ShieldCheck
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden
                  />
                )}
                <p>{t(privacy.key, { defaultValue: privacy.defaultValue })}</p>
              </div>

              {/* Group: Modell-Einstellungen */}
              <div className="space-y-4">
                <LabelRow
                  label={t("manager:ai.model")}
                  htmlFor="ai-model-input"
                >
                  <Input
                    id="ai-model-input"
                    value={selectedProvider.model}
                    placeholder={t("manager:ai.modelPlaceholder")}
                    onChange={(event) =>
                      updateTextProvider(selectedProvider.id, {
                        model: event.target.value,
                      })
                    }
                    className="w-full"
                  />
                </LabelRow>

                <LabelRow
                  label={t("manager:ai.temperature.label")}
                  htmlFor="ai-temperature"
                  description={t("manager:ai.temperature.help")}
                >
                  <div className="flex items-center gap-3">
                    <input
                      id="ai-temperature"
                      type="range"
                      aria-describedby="ai-temperature-hint"
                      min={AI.TEMP_MIN}
                      max={AI.TEMP_MAX}
                      step={0.1}
                      value={temperature}
                      aria-valuetext={t("manager:ai.temperature.value", { value: temperature.toFixed(1) })}
                      onChange={(event) =>
                        updateTextProvider(selectedProvider.id, {
                          temperature: Number(event.target.value),
                        })
                      }
                      className="h-11 w-full cursor-pointer accent-brand-primary"
                    />
                    <span className="w-10 shrink-0 text-right text-lg font-bold tabular-nums text-ink">
                      {temperature.toFixed(1)}
                    </span>
                  </div>
                </LabelRow>

                {selectedProvider.kind === "openai-compatible" && (
                  <LabelRow
                    label={t("manager:ai.baseUrl")}
                    htmlFor="ai-base-url"
                  >
                    <Input
                      id="ai-base-url"
                      value={selectedProvider.baseUrl ?? ""}
                      placeholder={t("manager:ai.baseUrlPlaceholder")}
                      onChange={(event) =>
                        updateTextProvider(selectedProvider.id, {
                          baseUrl: event.target.value,
                        })
                      }
                      className="w-full"
                    />
                  </LabelRow>
                )}
              </div>

              {/* Group: API-Schlüssel mit Test-Status inline */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={selectedProvider.keyConfigured ? "success" : "neutral"}>
                    {selectedProvider.keyConfigured
                      ? t("manager:ai.keyConfigured")
                      : t("manager:ai.keyNotConfigured")}
                  </Badge>
                  <Badge className="bg-surface-3 text-ink-medium">
                    {t(`manager:ai.kind.${selectedProvider.kind}`)}
                  </Badge>
                </div>
                <LabelRow
                  label={t("manager:ai.apiKey")}
                  htmlFor="ai-api-key"
                >
                  <Input
                    id="ai-api-key"
                    type="password"
                    value={keyInput}
                    placeholder={t("manager:ai.apiKeyPlaceholder")}
                    onChange={(event) => setKeyInput(event.target.value)}
                    disabled={testing || savingKey}
                    className="w-full"
                  />
                  <p
                    role="status"
                    className={clsx(
                      "text-xs empty:hidden mt-1",
                      testing ? "text-ink-medium"
                        : lastTest === "ok" ? "text-status-online-text" : "text-status-offline-text",
                    )}
                  >
                    {testing ? t("manager:ai.testing") : lastTest &&
                      (lastTestMessage || (lastTest === "ok" ? t("manager:ai.testOk") : t("manager:ai.testFailed")))}
                  </p>
                </LabelRow>
                <div className="flex flex-wrap gap-2 sm:pl-44">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => saveKey(selectedProvider.id)}
                    disabled={!keyInput.trim() || testing || savingKey}
                  >
                    {t("manager:ai.saveKey")}
                  </Button>
                  <AlertDialog
                    trigger={
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={!selectedProvider.keyConfigured || testing || savingKey}
                      >
                        {t("manager:ai.clearKey")}
                      </Button>
                    }
                    title={t("manager:profile.aiKeys.removeConfirmTitle", { label: selectedProvider.label })}
                    description={t("manager:ai.clearKeyDescription", { label: selectedProvider.label })}
                    confirmLabel={t("manager:ai.clearKey")}
                    confirmDisabled={!selectedProvider.keyConfigured || testing || savingKey}
                    onConfirm={() => clearKey(selectedProvider.id)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={testProvider}
                    disabled={testing || savingKey || testNeedsSave}
                    aria-describedby={testNeedsSave ? "ai-test-needs-save" : undefined}
                  >
                    {testing ? t("manager:ai.testing") : t("manager:ai.test")}
                  </Button>
                  {testNeedsSave && (
                    <p id="ai-test-needs-save" className="basis-full text-sm text-ink-subtle">
                      {t("manager:ai.testNeedsSave")}
                    </p>
                  )}
                </div>
              </div>
            </>
          )
        })()}
    </SectionCard>
  )
}

export default TextProviderSection
