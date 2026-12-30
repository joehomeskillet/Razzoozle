import { EVENTS } from "@razzoozle/common/constants"
import type { QuizzMeta } from "@razzoozle/common/types/game"
import type {
  ExperienceMode,
  LeaderboardMode,
  SelectedModes,
} from "@razzoozle/common/types/game/socket"
import Button from "@razzoozle/web/components/Button"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import { RadioGroup } from "@razzoozle/web/components/Radio"
import Select from "@razzoozle/web/components/Select"
import { ActionFooterCompact, LabelRow, ToggleField } from "@razzoozle/web/components/ui"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import {
  EmptyState,
  SearchField,
  SelectableRow,
} from "@razzoozle/web/features/manager/components/console"
import { listMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useClassManager } from "@razzoozle/web/features/manager/components/configurations/klassen/useClassManager"
import AssignmentCreateDialog from "./assignments/AssignmentCreateDialog"
import { ParticipantCapSetting } from "@razzoozle/web/features/manager/components/configurations/ParticipantCapSetting"
import {
  applyOptionsDraft,
  buildOptionsDraft,
  hasOptionsDraftChanges,
  withKlassenModeSelection,
  withTeamModeSelection,
  type OptionsDraft,
} from "@razzoozle/web/features/manager/components/configurations/ConfigSelectQuizz.optionsDraft"
import { useNavigate } from "@tanstack/react-router"
import {
  Flower2,
  Gauge,
  ListChecks,
  Pyramid,
  SearchX,
  SlidersHorizontal,
  Sparkles,
  Users,
  Waves,
  type LucideIcon,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

/** Manager-selectable experience modes (WP-EXP-05, extended WP-FLB-18) — UI option keys. */
export type ExperienceModeKey =
  "classic" | "pyramid_climb" | "deep_sea_escape" | "flower_battle"

interface ExperienceModeOption {
  key: ExperienceModeKey
  /** Wire value for SelectedModes.experienceMode (rust ExperienceMode binding). */
  wire: ExperienceMode
  /** Token in the experienceModesEnabled CSV allow-list (lowercase, no separators). */
  csvToken: string
  icon: LucideIcon
  /** Team play is required for this mode (E-13) — surfaces the assignment control. */
  requiresTeams?: boolean
}

// Four options total. flower_battle joined in WP-FLB-18 (csvToken "flowerbattle"
// mirrors the allow-list comment in packages/common/src/types/manager.ts —
// no server-side canonicalization of this token exists yet to grep against).
const EXPERIENCE_MODE_OPTIONS: readonly ExperienceModeOption[] = [
  { key: "classic", wire: "classic", csvToken: "classic", icon: ListChecks },
  {
    key: "pyramid_climb",
    wire: "pyramidClimb",
    csvToken: "pyramidclimb",
    icon: Pyramid,
    requiresTeams: true,
  },
  {
    key: "deep_sea_escape",
    wire: "deepSeaEscape",
    csvToken: "deepseaescape",
    icon: Waves,
  },
  {
    key: "flower_battle",
    wire: "flowerBattle",
    csvToken: "flowerbattle",
    icon: Flower2,
    requiresTeams: true,
  },
]

export const getPlayActionDisabledReasons = (
  selected: string | null,
  klassenMode: boolean,
  classId: string,
  reasons: { selectQuiz: string; selectClass: string },
) => {
  const selectQuizReason = selected ? undefined : reasons.selectQuiz

  return {
    copy: selectQuizReason,
    start:
      selectQuizReason ??
      (klassenMode && !classId ? reasons.selectClass : undefined),
  }
}

const END_SCREEN_DESCRIPTION_ID = "endscreen-select-label-desc"
const EXPERIENCE_MODE_DESCRIPTION_ID = "play-experience-mode-label-desc"
const CLASS_LIST_DESCRIPTION_ID = "play-klassen-mode-label-desc"

export interface EndScreenModeFieldProps {
  modes: readonly string[]
  value: string
  disabled: boolean
  onChange: (next: string) => void
}

/** End-screen choice plus the description of the selected option (P17). */
export const EndScreenModeField = ({
  modes,
  value,
  disabled,
  onChange,
}: EndScreenModeFieldProps) => {
  const { t } = useTranslation()

  if (modes.length <= 1) {
    return null
  }

  return (
    <LabelRow
      id="endscreen-select-label"
      label={t("manager:gameMode.endScreenSelectTitle")}
      htmlFor={modes.length > 3 ? "endscreen-select" : undefined}
      description={t(`manager:gameMode.endScreenModeDescription.${value}`)}
    >
      {modes.length <= 3 ? (
        <RadioGroup
          id="endscreen-select"
          data-testid="endscreen-select"
          name="play-endscreen-mode"
          value={value}
          onChange={onChange}
          options={modes.map((mode) => ({
            value: mode,
            label: t(`manager:gameMode.endScreenMode.${mode}`),
            disabled,
          }))}
          aria-labelledby="endscreen-select-label-title"
          aria-describedby={END_SCREEN_DESCRIPTION_ID}
          className="flex-row flex-wrap items-center gap-4"
        />
      ) : (
        <Select
          id="endscreen-select"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          aria-describedby={END_SCREEN_DESCRIPTION_ID}
          className="min-h-11 min-w-[9rem] sm:w-full"
        >
          {modes.map((mode) => (
            <option key={mode} value={mode}>
              {t(`manager:gameMode.endScreenMode.${mode}`)}
            </option>
          ))}
        </Select>
      )}
    </LabelRow>
  )
}

export interface ExperienceModeFieldProps {
  unlockedExperienceModes: ReadonlySet<string>
  active: boolean
  value: ExperienceModeKey
  disabled: boolean
  onChange: (next: ExperienceModeKey) => void
}

/** Experience-mode select plus the description of the selected option (P24). */
export const ExperienceModeField = ({
  unlockedExperienceModes,
  active,
  value,
  disabled,
  onChange,
}: ExperienceModeFieldProps) => {
  const { t } = useTranslation()

  return (
    <LabelRow
      id="play-experience-mode-label"
      label={t("manager:selectQuizz.experienceMode.label")}
      htmlFor="play-experience-mode"
      icon={Sparkles}
      disabled={!active}
      description={
        active
          ? t(
              `manager:selectQuizz.experienceMode.options.${value}.description`,
            )
          : t("manager:selectQuizz.experienceMode.lockedHint")
      }
    >
      <Select
        id="play-experience-mode"
        value={value}
        disabled={disabled || !active}
        onChange={(event) => onChange(event.target.value as ExperienceModeKey)}
        aria-describedby={EXPERIENCE_MODE_DESCRIPTION_ID}
        data-testid="experience-mode-select"
        className="min-h-11 min-w-[10rem] sm:w-full"
      >
        {EXPERIENCE_MODE_OPTIONS.map((opt) => (
          <option
            key={opt.key}
            value={opt.key}
            disabled={!unlockedExperienceModes.has(opt.csvToken)}
          >
            {t(`manager:selectQuizz.experienceMode.options.${opt.key}.name`)}
          </option>
        ))}
      </Select>
    </LabelRow>
  )
}

const ConfigSelectQuizz = () => {
  const { socket, isConnected } = useSocket()
  const { quizz: quizzList } = useConfig()
  const config = useConfig()
  const navigate = useNavigate()
  const { classes } = useClassManager()
  const [selectedId, setSelected] = useState<string | null>(null)
  const [scoringMode, setScoringMode] = useState<"speed" | "accuracy">("speed")
  const [teamMode, setTeamMode] = useState(false)
  const [teamAssignment, setTeamAssignment] = useState<"self" | "auto">("self")
  const [klassenMode, setKlassenMode] = useState(false)
  const [classId, setClassId] = useState<string>("")
  const [endScreen, setEndScreen] = useState<string>("full")
  const [roundRecap, setRoundRecap] = useState(false)
  const [leaderboard, setLeaderboard] = useState<LeaderboardMode>("top5")
  const [participantCap, setParticipantCap] = useState<number | null>(null)
  const [experienceMode, setExperienceMode] =
    useState<ExperienceModeKey>("classic")
  const [isOptionsPanelOpen, setIsOptionsPanelOpen] = useState(false)
  const [assignmentQuiz, setAssignmentQuiz] = useState<QuizzMeta | null>(null)
  const [search, setSearch] = useState("")
  // True from the create request until the server answers it.
  const [isOpeningLobby, setIsOpeningLobby] = useState(false)
  const { t } = useTranslation()
  const list = useMemo(() => quizzList.filter((q) => !q.archived), [quizzList])
  // Match subjects case-insensitively, as in the Quiz tab.
  const filteredList = useMemo(() => {
    const query = search.trim().toLowerCase()

    return query.length === 0
      ? list
      : list.filter((q) => q.subject.toLowerCase().includes(query))
  }, [list, search])

  const selected = useMemo(
    () =>
      selectedId && filteredList.some((q) => q.id === selectedId)
        ? selectedId
        : null,
    [filteredList, selectedId],
  )

  useEffect(() => {
    if (selectedId && !selected) setSelected(null)
  }, [selectedId, selected])

  // Parse endScreenModes CSV and set defaults
  useEffect(() => {
    const modes = config.endScreenModes?.split(",").map((m) => m.trim()) ?? [
      "full",
      "top3",
      "private",
    ]
    if (modes.length > 0) {
      setEndScreen(modes[0])
    }
  }, [config.endScreenModes])

  // Reset classId when klassenMode is toggled off
  useEffect(() => {
    if (!klassenMode) {
      setClassId("")
    }
  }, [klassenMode])

  // Reset classId if it points to an inactive class (WP-E4). The `active`
  // field only lands on the wire with WP-E1; `!== false` treats undefined as
  // active so every class stays selectable pre-merge.
  useEffect(() => {
    if (
      classId &&
      !classes.some(
        (cls) =>
          String(cls.id) === classId &&
          (cls as { active?: boolean }).active !== false,
      )
    ) {
      setClassId("")
    }
  }, [classes, classId])

  const handleSelect = (id: string) => () => setSelected(id)

  const handleQuizListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key, currentTarget, target } = event
    const forward = key === "ArrowRight" || key === "ArrowDown"
    const backward = key === "ArrowLeft" || key === "ArrowUp"
    if (!forward && !backward) return

    const radios = Array.from(currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]'))
    const index = radios.findIndex((radio) => radio === target)
    if (index < 0) return

    event.preventDefault()
    const next = radios[(index + (forward ? 1 : -1) + radios.length) % radios.length]
    if (next === target) return
    next.focus()
    next.click()
  }

  // Unlocked experience modes from the global CSV allow-list (toggled in the
  // game-mode tab, WP-879 EXP-05). None unlocked → the RadioGroup stays hidden.
  const unlockedExperienceModes = useMemo(() => {
    const tokens = (config.experienceModesEnabled ?? "")
      .split(",")
      .map((m) => m.trim().toLowerCase())
      .filter(Boolean)

    return new Set(tokens)
  }, [config.experienceModesEnabled])

  const experienceModesActive = EXPERIENCE_MODE_OPTIONS.some((o) =>
    unlockedExperienceModes.has(o.csvToken),
  )

  // Keep the selection on an unlocked mode when the allow-list changes.
  useEffect(() => {
    if (!experienceModesActive) {
      return
    }
    const current = EXPERIENCE_MODE_OPTIONS.find(
      (o) => o.key === experienceMode,
    )
    if (!current || !unlockedExperienceModes.has(current.csvToken)) {
      const first = EXPERIENCE_MODE_OPTIONS.find((o) =>
        unlockedExperienceModes.has(o.csvToken),
      )
      if (first) {
        setExperienceMode(first.key)
      }
    }
  }, [experienceModesActive, experienceMode, unlockedExperienceModes])

  // E-13: pyramid_climb and flower_battle are team play — surface the shared
  // team-assignment control and force teamMode in the create payload (server
  // soft-gates it regardless, evaluate_experience_start_gate treats both the
  // same way). Read from the COMMITTED experienceMode — handleSubmit only
  // ever reads committed state, never the in-dialog draft (see Sicherheitsnetz
  // note on handleSubmit below).
  const selectedRequiresTeams =
    experienceModesActive &&
    (EXPERIENCE_MODE_OPTIONS.find((o) => o.key === experienceMode)
      ?.requiresTeams ??
      false)

  const committedOptions: OptionsDraft = useMemo(
    () => ({
      scoringMode,
      teamMode,
      teamAssignment,
      klassenMode,
      classId,
      endScreen,
      roundRecap,
      leaderboard,
      participantCap,
      experienceMode,
    }),
    [
      scoringMode,
      teamMode,
      teamAssignment,
      klassenMode,
      classId,
      endScreen,
      roundRecap,
      leaderboard,
      participantCap,
      experienceMode,
    ],
  )

  // Draft-Semantik (star-brand.md Dialog-Muster, Owner-Entscheid 2026-08-04):
  // the options dialog edits `draft`, never the committed state above
  // directly. Only "Optionen übernehmen" (handleApplyOptions) copies the
  // draft into the committed setters. ×/Esc/Overlay/"Abbrechen" all route
  // through handleOptionsOpenChange(false): if the draft differs from
  // committed, the discard-changes warning opens instead of closing silently
  // (mgr-1). Confirmed "Verwerfen" discards; "Übernehmen" commits then closes.
  const [draft, setDraft] = useState<OptionsDraft>(committedOptions)
  const [showDiscardWarning, setShowDiscardWarning] = useState(false)

  // Same requires-teams gate as `selectedRequiresTeams`, but evaluated
  // against the in-dialog DRAFT experienceMode so the team-mode row reacts
  // immediately while the options dialog is still open (before "Optionen
  // übernehmen" commits anything).
  const draftRequiresTeams =
    experienceModesActive &&
    (EXPERIENCE_MODE_OPTIONS.find((o) => o.key === draft.experienceMode)
      ?.requiresTeams ??
      false)

  const handleOpenOptions = useCallback(() => {
    setDraft(buildOptionsDraft(committedOptions))
    setShowDiscardWarning(false)
    setIsOptionsPanelOpen(true)
  }, [committedOptions])

  const handleApplyOptions = useCallback(() => {
    const applied = applyOptionsDraft(draft, {
      setScoringMode,
      setTeamMode,
      setTeamAssignment,
      setKlassenMode,
      setClassId,
      setEndScreen,
      setRoundRecap,
      setLeaderboard,
      setParticipantCap,
      setExperienceMode,
    })
    if (!applied) return

    setShowDiscardWarning(false)
    setIsOptionsPanelOpen(false)
  }, [draft])

  const handleOptionsOpenChange = useCallback(
    (open: boolean) => {
      if (open) {
        setIsOptionsPanelOpen(true)
        return
      }
      // All three close paths (Esc, overlay, Abbrechen) land here.
      if (hasOptionsDraftChanges(draft, committedOptions)) {
        setShowDiscardWarning(true)
        return
      }
      setShowDiscardWarning(false)
      setIsOptionsPanelOpen(false)
    },
    [draft, committedOptions],
  )

  const handleDiscardChanges = useCallback(() => {
    setShowDiscardWarning(false)
    setIsOptionsPanelOpen(false)
  }, [])

  const handleApplyFromDiscardWarning = useCallback(() => {
    handleApplyOptions()
  }, [handleApplyOptions])

  // Sicherheitsnetz: handleSubmit reads ONLY the committed scoringMode /
  // teamMode / teamAssignment / klassenMode / classId / endScreen /
  // participantCap / experienceMode state — never `draft` — and only runs
  // when the manager clicks "Zum Warteraum" (quizz-start-btn), which emits
  // EVENTS.GAME.CREATE. The options dialog therefore can never reconfigure a
  // game that has already started: values are read exactly once, at game
  // creation time, from whatever was last committed via "Optionen
  // übernehmen" (or the field defaults if the dialog was never opened).
  const handleSubmit = useCallback(() => {
    if (!selected || isOpeningLobby) {
      return
    }

    // Check if klassenMode is on but no class is selected
    if (klassenMode && !classId) {
      toast.error(t("manager:selectQuizz.klassenModeNeedsClass"))
      return
    }

    // Check which modes are available and build the payload
    const selectedModes: SelectedModes = {}
    let hasCustomModes = false

    if (config.scoringMode !== undefined) {
      selectedModes.scoringMode = scoringMode
      hasCustomModes = true
    }

    // Experience presentation mode (WP-879 EXP-05): only send the selected
    // mode when it is unlocked — the server clamps against the same allow-list.
    if (experienceModesActive) {
      const opt = EXPERIENCE_MODE_OPTIONS.find((o) => o.key === experienceMode)
      if (opt && unlockedExperienceModes.has(opt.csvToken)) {
        selectedModes.experienceMode = opt.wire
        hasCustomModes = true
      }
    }

    const isClassicExperience =
      !selectedModes.experienceMode || selectedModes.experienceMode === "classic"

    if (isClassicExperience) {
      selectedModes.leaderboard = leaderboard
      hasCustomModes = true
    }

    if (roundRecap && isClassicExperience) {
      selectedModes.roundRecap = true
      hasCustomModes = true
    }

    if (config.teamMode === true) {
      // E-13: pyramid_climb / flower_battle imply team play — force team
      // mode + assignment even when the standalone team toggle is off.
      const effectiveTeamMode =
        selectedModes.experienceMode !== "deepSeaEscape" && (teamMode || selectedRequiresTeams)
      selectedModes.teamMode = effectiveTeamMode
      if (effectiveTeamMode) {
        selectedModes.teamAssignment = teamAssignment
      }
      hasCustomModes = true
    }

    if (config.klassenEnabled === true) {
      selectedModes.klassen = klassenMode
      hasCustomModes = true
    }

    const endScreenModes =
      config.endScreenModes?.split(",").map((m) => m.trim()) ?? []
    if (endScreenModes[0]) {
      selectedModes.endScreen = (
        endScreenModes.includes(endScreen) ? endScreen : endScreenModes[0]
      ) as SelectedModes["endScreen"]
      hasCustomModes = true
    }

    // Participant cap from manager form (optional)
    if (participantCap !== null) {
      selectedModes.participantCap = participantCap
      hasCustomModes = true
    }

    setIsOpeningLobby(true)

    if (hasCustomModes) {
      socket.emit(EVENTS.GAME.CREATE, {
        quizzId: selected,
        selectedModes,
        classId: klassenMode && classId ? parseInt(classId, 10) : undefined,
      })
    } else {
      socket.emit(EVENTS.GAME.CREATE, selected)
    }
  }, [
    socket,
    selected,
    config,
    scoringMode,
    teamMode,
    teamAssignment,
    klassenMode,
    classId,
    endScreen,
    roundRecap,
    leaderboard,
    participantCap,
    experienceModesActive,
    experienceMode,
    unlockedExperienceModes,
    selectedRequiresTeams,
    isOpeningLobby,
    t,
  ])

  // The server refuses a create (hourly limit, inactive class) with this event.
  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message, params) => {
    setIsOpeningLobby(false)
    toast.error(t(message, params))
  })

  // The answer to a request sent before the connection dropped never arrives.
  useEffect(() => {
    if (!isConnected) {
      setIsOpeningLobby(false)
    }
  }, [isConnected])

  const handleCopyLink = async (mode: "solo" | "study") => {
    if (!selected) {
      return
    }

    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/quizz/${encodeURIComponent(selected)}/${mode}`,
      )
      if (mode === "solo") {
        toast.success(t("common:copied"))
        return
      }
      // Two sentences to read, so they get their own lines and more time.
      toast.success(
        <span>
          <span className="block">{t("common:copied")}</span>
          <span className="block font-normal">{t("manager:selectQuizz.studyLinkHint")}</span>
        </span>,
        { duration: 8000 },
      )
    } catch {
      toast.error(t("manager:result.share.copyFailed"))
    }
  }

  // Parse endScreenModes for the select
  const endScreenModesList = useMemo(() => {
    return (
      config.endScreenModes?.split(",").map((m) => m.trim()) ?? [
        "full",
        "top3",
        "private",
      ]
    )
  }, [config.endScreenModes])

  const assignmentActions = config.klassenEnabled === true ? [{
    key: "play-assignment",
    iconName: "Assign",
    intent: "secondary",
    showLabelOnLaptop: true,
    testId: "play-assignment-btn",
    label: t("manager:assignments.createTitle"),
    onClick: () => {
      const quiz = filteredList.find((entry) => entry.id === selected)
      if (quiz) setAssignmentQuiz(quiz)
    },
    disabled: !selected,
    disabledReason: selected ? undefined : t("manager:quizz.pleaseSelect"),
    popup: {
      hasPopup: "dialog",
      controls: "play-assignment-panel",
      expanded: assignmentQuiz !== null,
    },
  } as const] : []

  if (list.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <PageHeader
          title={t("manager:tabs.play")}
          subtitle={t("manager:selectQuizz.intro")}
        />
        <div className="flex min-h-0 flex-1 flex-col justify-center">
          <EmptyState
            icon={ListChecks}
            headline={t("manager:quizz.notFound")}
            hint={t("manager:quizz.pleaseCreate")}
            action={{
              label: t("manager:quizz.create"),
              onClick: () => void navigate({ to: "/manager/quizz" }),
            }}
          />
        </div>
        {assignmentActions.length > 0 && <ActionFooterCompact instanceId="play" actions={assignmentActions} /> /* token-ok: early return, never beside the footer below */}
      </div>
    )
  }

  const footerControlsDisabled = !selected
  const actionDisabledReasons = getPlayActionDisabledReasons(
    selected,
    klassenMode,
    classId,
    {
      selectQuiz: t("manager:quizz.pleaseSelect"),
      selectClass: t("manager:selectQuizz.klassenModeNeedsClass"),
    },
  )
  const startOptionsTitle = t("manager:selectQuizz.optionsTitle", {
    defaultValue: "Startoptionen",
  })
  const optionsContent = (
    <div className="mt-4 grid grid-cols-1 gap-3">
      {config.scoringMode !== undefined && (
        <LabelRow
          id="play-scoring-mode-label"
          label={t("manager:gameMode.scoringTitle")}
          icon={Gauge}
        >
          <RadioGroup
            id="play-scoring-mode"
            data-testid="play-scoring-mode"
            name="play-scoring-mode"
            value={draft.scoringMode}
            onChange={(v) =>
              setDraft((prev) => ({
                ...prev,
                scoringMode: v === "accuracy" ? "accuracy" : "speed",
              }))
            }
            options={[
              {
                value: "speed",
                label: t("manager:gameMode.speedMode"),
                disabled: footerControlsDisabled,
              },
              {
                value: "accuracy",
                label: t("manager:gameMode.accuracyMode"),
                disabled: footerControlsDisabled,
              },
            ]}
            aria-labelledby="play-scoring-mode-label-title"
            className="flex-row flex-wrap items-center gap-4"
          />
        </LabelRow>
      )}

      {/* Visible-but-locked when the allow-list toggle (Mode tab) is off
          (crit-1 c) — an option that disappears without explanation reads as
          "not built yet"; a disabled control with a pointer to the switch
          that unlocks it reads as "not turned on yet". */}
      <ExperienceModeField
        unlockedExperienceModes={unlockedExperienceModes}
        active={experienceModesActive}
        value={draft.experienceMode}
        disabled={footerControlsDisabled}
        onChange={(next) =>
          setDraft((prev) => ({ ...prev, experienceMode: next }))
        }
      />

      {config.teamMode === true && draft.experienceMode !== "deep_sea_escape" && (
        <LabelRow
          id="play-team-mode-label"
          label={t("manager:gameMode.teamMode")}
          icon={Users}
        >
          <RadioGroup
            id="play-team-mode"
            data-testid="play-team-mode"
            name="play-team-mode"
            value={
              draft.teamMode || draftRequiresTeams
                ? draft.teamAssignment
                : "off"
            }
            onChange={(v) =>
              setDraft((prev) =>
                withTeamModeSelection(prev, v as "off" | "self" | "auto"),
              )
            }
            options={[
              ...(!draftRequiresTeams
                ? [
                    {
                      value: "off",
                      label: t("common:off", { defaultValue: "Aus" }),
                      disabled: footerControlsDisabled,
                    },
                  ]
                : []),
              {
                value: "self",
                label: t("manager:selectQuizz.teamAssignment.self"),
                disabled: footerControlsDisabled || draftRequiresTeams,
              },
              {
                value: "auto",
                label: t("manager:selectQuizz.teamAssignment.auto"),
                disabled: footerControlsDisabled || draftRequiresTeams,
              },
            ]}
            aria-labelledby="play-team-mode-label-title"
            className="flex-row flex-wrap items-center gap-4"
          />
        </LabelRow>
      )}

      {config.klassenEnabled === true && (
        <LabelRow
          id="play-klassen-mode-label"
          label={t("manager:selectQuizz.playWithClassList")}
          description={t("manager:selectQuizz.playWithClassListDescription")}
        >
          <RadioGroup
            id="play-klassen-mode"
            data-testid="play-klassen-mode"
            name="play-klassen-mode"
            value={draft.klassenMode ? "on" : "off"}
            onChange={(v) =>
              setDraft((prev) => withKlassenModeSelection(prev, v === "on"))
            }
            options={[
              {
                value: "off",
                label: t("common:off", { defaultValue: "Aus" }),
                disabled: footerControlsDisabled,
              },
              {
                value: "on",
                label: t("common:on", { defaultValue: "An" }),
                disabled: footerControlsDisabled,
              },
            ]}
            aria-labelledby="play-klassen-mode-label-title"
            aria-describedby={CLASS_LIST_DESCRIPTION_ID}
            className="flex-row flex-wrap items-center gap-4"
          />
        </LabelRow>
      )}

      {config.klassenEnabled === true && draft.klassenMode && (
        <LabelRow
          label={t("manager:selectQuizz.selectClass")}
          htmlFor="class-select"
          className="**:min-w-0"
        >
          <Select
            id="class-select"
            value={draft.classId}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, classId: e.target.value }))
            }
            data-testid="class-select"
            disabled={footerControlsDisabled}
            className="w-full min-w-0 max-w-72 sm:w-full"
          >
            <option value="">{t("manager:selectQuizz.chooseClass")}</option>
            {classes
              .filter((cls) => (cls as { active?: boolean }).active !== false)
              .map((cls) => (
                <option key={cls.id} value={String(cls.id)}>
                  {cls.name}
                </option>
              ))}
          </Select>
        </LabelRow>
      )}

      <ToggleField
        id="play-round-recap"
        label={t("manager:selectQuizz.roundRecap")}
        description={t("manager:selectQuizz.roundRecapClassicOnly")}
        checked={draft.roundRecap && (!experienceModesActive || draft.experienceMode === "classic")}
        disabled={footerControlsDisabled || (experienceModesActive && draft.experienceMode !== "classic")}
        onChange={(checked) => setDraft((prev) => ({ ...prev, roundRecap: checked }))}
      />

      {(!experienceModesActive || draft.experienceMode === "classic") && (
        <LabelRow
          id="leaderboard-select-label"
          label={t("manager:gameMode.leaderboardTitle")}
        >
          <RadioGroup
            id="leaderboard-select"
            data-testid="leaderboard-select"
            name="play-leaderboard-mode"
            value={draft.leaderboard}
            onChange={(v) =>
              setDraft((prev) => ({
                ...prev,
                leaderboard: v === "all" ? "all" : "top5",
              }))
            }
            options={[
              {
                value: "top5",
                label: t("manager:gameMode.leaderboard.top5"),
                disabled: footerControlsDisabled,
              },
              {
                value: "all",
                label: t("manager:gameMode.leaderboard.all"),
                disabled: footerControlsDisabled,
              },
            ]}
            aria-labelledby="leaderboard-select-label-title"
            className="flex-row flex-wrap items-center gap-4"
          />
        </LabelRow>
      )}

      <EndScreenModeField
        modes={endScreenModesList}
        value={draft.endScreen}
        disabled={footerControlsDisabled}
        onChange={(next) =>
          setDraft((prev) => ({ ...prev, endScreen: next }))
        }
      />

      <ParticipantCapSetting
        value={draft.participantCap}
        onChange={(cap) =>
          setDraft((prev) => ({ ...prev, participantCap: cap }))
        }
        disabled={footerControlsDisabled}
        testIdPrefix="select-quizz-"
      />
    </div>
  )

  return (
    <>
      <div className="flex flex-1 flex-col">
        <div className="mb-4 flex shrink-0 flex-col gap-3">
          <PageHeader
            title={t("manager:tabs.play")}
            subtitle={t("manager:selectQuizz.intro")}
          />
          <SearchField
            id="play-quizz-search"
            value={search}
            onChange={setSearch}
            placeholder={t("manager:quizz.searchPlaceholder")}
            label={t("manager:quizz.search")}
            className="relative w-full"
          />
        </div>

        {filteredList.length === 0 ? (
          <EmptyState
            icon={SearchX}
            headline={t("manager:quizz.noResults")}
            hint={t("manager:quizz.noResultsHint")}
          />
        ) : (
          <div
            role="radiogroup"
            aria-label={t("manager:quizz.startGame")}
            onKeyDown={handleQuizListKeyDown}
            className="min-h-0 flex-1 space-y-3 -mx-0.5 p-0.5"
            ref={listMotion("play", filteredList.length)}
          >
            {filteredList.map((quizz, index) => (
              <div key={quizz.id}>
                <SelectableRow
                  data-testid={`quizz-row-${quizz.id}`}
                  title={quizz.subject}
                  meta={
                    quizz.questionCount != null
                      ? t("manager:selectQuizz.meta.questions", {
                          count: quizz.questionCount,
                        })
                      : undefined
                  }
                  selected={selected === quizz.id}
                  tabIndex={(selected ? selected === quizz.id : index === 0) ? 0 : -1}
                  onClick={handleSelect(quizz.id)}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      <DialogPanel
        open={isOptionsPanelOpen}
        onOpenChange={handleOptionsOpenChange}
        titleId="play-options-title"
        contentId="play-options-panel"
        contentTestId="play-options-panel"
        scrollable
        title={startOptionsTitle}
        headerIcon={SlidersHorizontal}
        subtitle={t("manager:selectQuizz.optionsActivateHint")}
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleOptionsOpenChange(false)}
              data-testid="play-options-cancel-btn"
            >
              {t("common:cancel")}
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={handleApplyOptions}
              disabled={typeof draft.participantCap === "string"}
              data-testid="play-options-apply-btn"
            >
              {t("manager:selectQuizz.applyOptions")}
            </Button>
          </>
        }
      >
        {optionsContent}
      </DialogPanel>

      <DialogPanel
        open={showDiscardWarning}
        onOpenChange={(open) => {
          // Esc / overlay on the warning only dismisses the prompt and
          // returns to the still-open options dialog with the draft intact.
          if (!open) {
            setShowDiscardWarning(false)
          }
        }}
        titleId="play-options-discard-title"
        contentTestId="play-options-discard-panel"
        maxWidth="md"
        title={t("manager:selectQuizz.discardChangesDialog.title")}
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={handleDiscardChanges}
              data-testid="play-options-discard-btn"
            >
              {t("manager:selectQuizz.discardChangesDialog.discard")}
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={handleApplyFromDiscardWarning}
              disabled={typeof draft.participantCap === "string"}
              data-testid="play-options-discard-apply-btn"
            >
              {t("manager:selectQuizz.discardChangesDialog.apply")}
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-subtle">
          {t("manager:selectQuizz.discardChangesDialog.description")}
        </p>
      </DialogPanel>

      {assignmentQuiz && (
        <AssignmentCreateDialog
          quiz={assignmentQuiz}
          classes={classes}
          onClose={() => {
            setAssignmentQuiz(null)
            requestAnimationFrame(() => document.getElementById("play-assignment-panel-trigger")?.focus())
          }}
        />
      )}

      <ActionFooterCompact
        instanceId="play"
        actions={[
          {
            key: "play-copy",
            iconName: "Copy",
            intent: "secondary",
            testId: "play-copy-btn",
            label: t("manager:selectQuizz.copySoloLink"),
            onClick: () => void handleCopyLink("solo"),
            disabled: actionDisabledReasons.copy !== undefined,
            disabledReason: actionDisabledReasons.copy,
          },
          {
            key: "play-copy-study",
            iconName: "Eye",
            intent: "secondary",
            testId: "play-copy-study-btn",
            label: t("manager:selectQuizz.copyStudyLink"),
            onClick: () => void handleCopyLink("study"),
            disabled: actionDisabledReasons.copy !== undefined,
            disabledReason: actionDisabledReasons.copy,
          },
          ...assignmentActions,
          {
            key: "play-options",
            iconName: "SlidersHorizontal",
            intent: "secondary",
            testId: "play-options-btn",
            label: startOptionsTitle,
            onClick: handleOpenOptions,
            popup: {
              hasPopup: "dialog",
              controls: "play-options-panel",
              expanded: isOptionsPanelOpen,
            },
          },
          {
            key: "play-start",
            iconName: "Play",
            intent: "primary",
            testId: "quizz-start-btn",
            label: t("manager:quizz.openLobby"),
            onClick: handleSubmit,
            disabled:
              isOpeningLobby || actionDisabledReasons.start !== undefined,
            disabledReason: actionDisabledReasons.start,
          },
        ]}
      />
    </>
  )
}

export default ConfigSelectQuizz
