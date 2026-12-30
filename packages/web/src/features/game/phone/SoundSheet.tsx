import * as Dialog from "@radix-ui/react-dialog"
import Button from "@razzoozle/web/components/Button"
import { useMotionReduced } from "@razzoozle/web/features/theme/preferences"
import clsx from "clsx"
import type { JSX } from "react"
import { useTranslation } from "react-i18next"
import { useHapticsStore } from "../stores/haptics"
import { useSoundStore } from "../stores/sound"
import { hapticConfirm, isHapticsSupported } from "../utils/haptics"

function Switch({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  const still = useMotionReduced()
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onToggle}
      className="phone-row flex min-h-16 w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b-2 border-ink py-3 text-left"
    >
      {label}
      <span
        aria-hidden
        className={clsx("flex h-8 w-14 shrink-0 items-center rounded-full border-2 border-ink px-0.5", on ? "bg-brand-primary" : "bg-surface")}
      >
        <span className={clsx("size-6 rounded-full", !still && "transition-transform", on ? "translate-x-6 bg-surface" : "bg-ink")} />
      </span>
    </button>
  )
}

/** The button for the sound and its sheet. Sound and vibration are kept on this phone. */
export function SoundSheet(): JSX.Element {
  const { t } = useTranslation()
  const { localMuted, toggle: toggleSound } = useSoundStore()
  const { enabled, toggle: toggleVibration } = useHapticsStore()
  const still = useMotionReduced()

  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button type="button" className="min-h-11 min-w-11 shrink-0 text-right font-semibold underline decoration-2 underline-offset-4">
          {t("game:phone.sound.title")}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={clsx("fixed inset-0 z-50 bg-overlay", !still && "animate-overlay-in")} />
        <Dialog.Content
          aria-describedby={undefined}
          className={clsx(
            "fixed inset-x-0 bottom-0 z-50 mx-auto max-h-full max-w-lg overflow-y-auto bg-surface px-5 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink",
            !still && "animate-sheet-in",
          )}
        >
          <Dialog.Title className="sr-only">{t("game:phone.sound.title")}</Dialog.Title>
          <Switch label={t("game:phone.sound.title")} on={!localMuted} onToggle={toggleSound} />
          {isHapticsSupported() ? (
            <Switch
              label={t("game:phone.sound.vibration")}
              on={enabled}
              onToggle={() => {
                toggleVibration()
                if (!enabled) hapticConfirm()
              }}
            />
          ) : (
            <p className="phone-text py-4">{t("game:phone.sound.noVibration")}</p>
          )}
          <Dialog.Close asChild>
            <Button className="phone-button mt-5 w-full">{t("common:close")}</Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
