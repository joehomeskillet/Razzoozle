import { getCustomLogo } from "@razzoozle/common/types/theme"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import { InlineNotice } from "@razzoozle/web/components/manager/InlineNotice"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import { ActionFooterCompact, Segmented } from "@razzoozle/web/components/ui"
import { resolveCharacterMode } from "@razzoozle/web/features/characters/useCharacters"
import {
  resetTriggerFromClick,
  restoreResetFocus,
} from "@razzoozle/web/features/manager/components/configurations/ConfigSkeleton"
import { useMotionReduced } from "@razzoozle/web/features/theme/preferences"
import clsx from "clsx"
import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { DesignPreview } from "./DesignPreview"
import { MAIN_TONES } from "./mainColor"
import { playTestTone } from "./testTone"
import { useConfigTheme } from "./useConfigTheme"

interface SettingProps {
  title: string
  hint: ReactNode
  hintId: string
  /** Stands beside the title. */
  control?: ReactNode
  children?: ReactNode
}

const Setting = ({ title, hint, hintId, control, children }: SettingProps) => (
  <section className="border-t border-line py-2 lg:py-1 last:pb-0 max-lg:first:border-t-0">
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {control}
    </div>
    <p id={hintId} className="mt-0.5 text-sm text-ink-subtle lg:leading-4">{hint}</p>
    {children}
  </section>
)

const ConfigTheme = () => {
  const theme = useConfigTheme()
  const { draft, saveState, error, leaveBlocker } = theme
  const { t } = useTranslation()
  const deviceReducesMotion = useMotionReduced(false)
  const id = useId()
  const [playKey, setPlayKey] = useState(0)
  const [confirmingReset, setConfirmingReset] = useState(false)
  const resetTrigger = useRef<HTMLElement | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const chooseButton = useRef<HTMLButtonElement>(null)
  const notices = useRef<HTMLDivElement>(null)

  const saving = saveState === "saving"
  const failed = saveState === "retry"
  // The save button is always in view, what went wrong may have been scrolled away.
  useEffect(() => {
    if (failed) notices.current?.scrollIntoView({ block: "nearest" })
  }, [failed])

  const logo = getCustomLogo(draft.logo)
  const characterMode = resolveCharacterMode(draft)
  const tone = MAIN_TONES.find(({ hex }) => hex.toLowerCase() === draft.colorPrimary.toLowerCase())
  const mode = <Mode extends "off" | "quiet" | "calm" | "normal" | "reduced" | "full">(value: Mode) =>
    ({ value, label: t(`manager:design.modes.${value}`) })
  // Only the reasons say more than that saving has failed.
  const reason = error?.startsWith("errors:") && error !== "errors:theme.saveFailed" ? t(error) : undefined

  return (
    <>
      <div className="flex flex-1 flex-col gap-4 lg:gap-2">
        <PageHeader title={t("manager:tabs.design")} note={t("manager:design.scope")} />

        {(failed || theme.changedElsewhere || theme.customized) && (
          <div ref={notices} className="flex flex-col gap-2">
            {failed && (
              <InlineNotice tone="error">{t("manager:design.failed")}{reason && ` ${reason}`}</InlineNotice>
            )}
            {theme.changedElsewhere && (
              <InlineNotice tone="info">{t("manager:design.changedElsewhere")}</InlineNotice>
            )}
            {theme.customized && <p className="text-sm text-ink-muted">{t("manager:design.legacy")}</p>}
          </div>
        )}

        <div className="grid gap-x-8 gap-y-2 lg:grid-cols-2 lg:items-start">
          <div className="min-w-0">
            <p role="status" className="sr-only">
              {(saving || saveState === "saved") && t(`manager:design.${saveState}`)}
            </p>
            {/* Below lg the preview stays at the top: what gets the focus must stop beneath it. */}
            <fieldset data-testid="design-settings" disabled={saving} className="min-w-0 max-lg:**:scroll-mt-72 phone-sideways:**:scroll-mt-0">
              <Setting
                title={t("manager:design.logo")}
                hint={<>{t("manager:design.logoHint")} {t("manager:design.logoFormat")}</>}
                hintId={`${id}-logo`}
              >
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Button
                    ref={chooseButton}
                    type="button"
                    variant="secondary"
                    size="sm"
                    data-testid="design-logo-choose"
                    aria-describedby={`${id}-logo`}
                    onClick={() => fileInput.current?.click()}
                  >
                    {t(logo ? "manager:design.logoChange" : "manager:design.logoChoose")}
                  </Button>
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    data-testid="design-logo-file"
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      // The same file can be chosen again.
                      event.target.value = ""
                      if (file) void theme.chooseLogo(file)
                    }}
                  />
                  <span className="min-w-0 flex-1 text-sm wrap-anywhere text-ink-subtle">
                    {logo ? theme.logoName : t("manager:design.logoEmpty")}
                  </span>
                  {logo && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid="design-logo-remove"
                      className="underline underline-offset-4"
                      onClick={() => {
                        theme.removeLogo()
                        chooseButton.current?.focus()
                      }}
                    >
                      {t("manager:design.logoRemove")}
                    </Button>
                  )}
                </div>
                {theme.logoError && (
                  <p role="alert" className="mt-1 text-sm font-medium text-status-offline-text">{t(theme.logoError)}</p>
                )}
              </Setting>

              <Setting
                title={t("manager:design.color")}
                hint={t("manager:design.colorHint")}
                hintId={`${id}-color`}
                control={
                  <p data-testid="design-color-name" className="text-sm font-medium text-ink">
                    {t(tone ? `manager:design.tones.${tone.id}` : "manager:design.customColor")}
                  </p>
                }
              >
                <fieldset
                  data-testid="design-color"
                  aria-describedby={`${id}-color`}
                  className="mt-1.5 -ml-1 flex min-w-0 flex-wrap items-center gap-x-1"
                >
                  <legend className="sr-only">{t("manager:design.color")}</legend>
                  {MAIN_TONES.map(({ id: name, hex }) => (
                    <label
                      key={name}
                      title={t(`manager:design.tones.${name}`)}
                      className="relative grid size-11 cursor-pointer place-items-center lg:size-10"
                    >
                      <input
                        type="radio"
                        name={`${id}-color`}
                        value={hex}
                        checked={tone?.id === name}
                        onChange={() => theme.setColor(hex)}
                        className="peer sr-only focus-visible:outline-none"
                      />
                      <span
                        aria-hidden
                        className="absolute inset-1 rounded-lg border-2 border-transparent peer-checked:border-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-primary lg:inset-0.5"
                      />
                      <span aria-hidden className="size-7 rounded-md" style={{ backgroundColor: hex }} />
                      <span className="sr-only">{t(`manager:design.tones.${name}`)}</span>
                    </label>
                  ))}
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 pl-1 text-sm font-medium text-ink lg:min-h-10">
                    {t("manager:design.customColor")}
                    <input
                      type="color"
                      value={theme.pickedColor}
                      onChange={(event) => theme.setColor(event.target.value)}
                      className={clsx(
                        "size-9 cursor-pointer rounded-lg bg-surface p-1",
                        tone ? "border-2 border-hairline" : "border-2 border-ink",
                      )}
                    />
                  </label>
                </fieldset>
                <div role="status">
                  {theme.darkened && (
                    <p className="mt-1 flex gap-2 text-sm text-ink">
                      <span aria-hidden className="mt-0.5 size-4 shrink-0 rounded-sm" style={{ backgroundColor: draft.colorPrimary }} />
                      {t("manager:design.darkened")}
                    </p>
                  )}
                </div>
              </Setting>

              <Setting
                title={t("manager:design.sound")}
                hint={t("manager:design.soundHint")}
                hintId={`${id}-sound`}
                control={
                  <Segmented
                    hideLabel
                    testId="design-sound"
                    label={t("manager:design.sound")}
                    describedBy={`${id}-sound`}
                    disabled={saving}
                    value={draft.soundMode}
                    options={[mode("off"), mode("quiet"), mode("normal")]}
                    onChange={(soundMode) => {
                      theme.change({ soundMode })
                      playTestTone(soundMode)
                    }}
                  />
                }
              />
              <Setting
                title={t("manager:design.motion")}
                hint={t("manager:design.motionHint")}
                hintId={`${id}-motion`}
                control={
                  <Segmented
                    hideLabel
                    testId="design-motion"
                    label={t("manager:design.motion")}
                    describedBy={`${id}-motion`}
                    disabled={saving}
                    value={draft.motionMode}
                    options={[mode("off"), mode("calm"), mode("normal")]}
                    onChange={(motionMode) => {
                      theme.change({ motionMode })
                      setPlayKey((key) => key + 1)
                    }}
                  />
                }
              />
              <Setting
                title={t("manager:design.characters")}
                hint={<>
                  {t("manager:design.charactersHint")}
                  {draft.characterMode === undefined && characterMode === "off" && <>{" "}{t("manager:design.charactersWithLogo")}</>}
                </>}
                hintId={`${id}-characters`}
                control={
                  <Segmented
                    hideLabel
                    testId="design-characters"
                    label={t("manager:design.characters")}
                    describedBy={`${id}-characters`}
                    disabled={saving}
                    value={characterMode}
                    options={[mode("off"), mode("reduced"), mode("full")]}
                    onChange={(characterMode) => theme.change({ characterMode })}
                  />
                }
              />
            </fieldset>
          </div>

          <section
            aria-label={t("manager:theme.preview.title")}
            className={clsx(
              "sticky top-0 z-10 bg-surface",
              // Below lg it stands above the settings and stays there, also over the padding of the panel.
              "max-lg:order-first max-lg:-top-4 max-lg:border-b max-lg:border-line max-lg:pt-1 sm:max-lg:-top-6",
              // On a phone held sideways it would cover the settings: it scrolls along.
              "phone-sideways:static",
            )}
          >
            <DesignPreview draft={draft} playKey={playKey} />
            <div className="mt-1 flex flex-wrap items-center gap-x-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="design-test"
                className="-ml-3 underline underline-offset-4"
                onClick={() => {
                  playTestTone(draft.soundMode)
                  setPlayKey((key) => key + 1)
                }}
              >
                {t("manager:design.test")}
              </Button>
              {/* On a phone the settings below say the same, except what the device does. */}
              <p role="status" className={clsx("text-sm text-ink-subtle", !deviceReducesMotion && "max-lg:sr-only")}>
                {t("manager:design.status", {
                  sound: t(`manager:design.modes.${draft.soundMode}`),
                  motion: t(`manager:design.modes.${draft.motionMode}`),
                })}
                {deviceReducesMotion && ` · ${t("manager:design.deviceReduced")}`}
              </p>
            </div>
          </section>
        </div>
      </div>

      <ActionFooterCompact
        instanceId="design"
        actions={[
          {
            key: "design-reset",
            iconName: "Reset",
            intent: "secondary",
            testId: "design-reset-btn",
            label: t("manager:design.reset"),
            disabled: saving,
            disabledReason: t("manager:reasons.busy"),
            onClick: (event?: { currentTarget: EventTarget | null }) => {
              resetTrigger.current = resetTriggerFromClick(event)
              setConfirmingReset(true)
            },
          },
          {
            key: "design-save",
            iconName: "Save",
            intent: "primary",
            testId: "design-save-btn",
            label: t(`manager:design.${saveState}`),
            onClick: theme.save,
            disabled: !theme.isDirty || saving || theme.readingLogo,
            disabledReason: t(saving || theme.readingLogo ? "manager:reasons.busy" : "manager:reasons.noChanges"),
          },
        ]}
      />

      <AlertDialog
        open={leaveBlocker.status === "blocked"}
        onOpenChange={(open) => {
          if (!open) {
            leaveBlocker.reset?.()
          }
        }}
        title={t("manager:editor.leaveTitle")}
        description={t("manager:theme.leaveDescription")}
        confirmLabel={t("manager:editor.discard")}
        onConfirm={() => leaveBlocker.proceed?.()}
      />

      <AlertDialog
        open={confirmingReset}
        onOpenChange={(open) => {
          if (open) return
          setConfirmingReset(false)
          restoreResetFocus(resetTrigger.current)
        }}
        title={t("manager:design.resetTitle")}
        description={[
          t("manager:design.resetText"),
          theme.losesMore && t("manager:design.resetLegacy"),
        ].filter(Boolean).join("\n")}
        confirmLabel={t("manager:design.resetConfirm")}
        confirmVariant="primary"
        onConfirm={theme.restoreOriginal}
      />
    </>
  )
}

export default ConfigTheme
