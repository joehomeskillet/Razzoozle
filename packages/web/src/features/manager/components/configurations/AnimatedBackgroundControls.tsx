import type { ThemeBackgrounds } from "@razzoozle/common/types/theme"
import ToggleField from "@razzoozle/web/components/ui/ToggleField"
import {
  SectionCard,
  SubGroup,
} from "@razzoozle/web/features/manager/components/console"
import { Sparkles } from "lucide-react"
import { useTranslation } from "react-i18next"

export interface AnimatedBackgroundControlsProps {
  /** The draft's per-slot animated-background config (draft.backgrounds.animated). */
  value: ThemeBackgrounds["animated"]
  /** Persist a per-slot field change back into the draft Theme. */
  onChange: (next: ThemeBackgrounds["animated"]) => void
}

const SLOTS = [
  { key: "managerGame", label: "manager:theme.landscape.stage" },
  { key: "playerGame", label: "manager:theme.landscape.phone" },
] as const

/**
 * Keep the existing wire values and saved settings for cached editors.
 */
const AnimatedBackgroundControls = ({
  value,
  onChange,
}: AnimatedBackgroundControlsProps) => {
  const { t } = useTranslation()

  return (
    <SectionCard
      icon={<Sparkles className="size-5" />}
      title={t("manager:theme.landscape.title")}
    >
      {SLOTS.map(({ key, label }) => (
        <SubGroup key={key}>
          {/* ToggleField extends its 28px track to a 44px touch target (D8). */}
          <ToggleField
            id={`anim-bg-${key}-toggle`}
            label={t(label)}
            checked={value[key].type === "creamBackdrop"}
            onChange={(enabled) => onChange({
              ...value,
              [key]: { ...value[key], type: enabled ? "creamBackdrop" : "none" },
            })}
          />
        </SubGroup>
      ))}
    </SectionCard>
  )
}

export default AnimatedBackgroundControls
