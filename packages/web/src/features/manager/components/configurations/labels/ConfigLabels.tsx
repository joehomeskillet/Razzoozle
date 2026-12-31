import { rowListClass } from "../../console/rowStyles"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Input from "@razzoozle/web/components/Input"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import {
  EmptyState,
  ListRow,
} from "@razzoozle/web/features/manager/components/console"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import { EVENTS } from "@razzoozle/common/constants"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { SquarePen, Tags, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import type { Label } from "./useLabelManager"
import { useLabelManager } from "./useLabelManager"
import EditLabelDialog from "./EditLabelDialog"

const ConfigLabels = () => {
  const {
    labels,
    hasLabels,
    pendingDeleteLabel,
    setPendingDeleteLabel,
    handleCreateLabel,
    handleUpdateLabel,
    handleDeleteLabel,
  } = useLabelManager()

  const { t } = useTranslation()
  const [pendingEditLabel, setPendingEditLabel] = useState<Label | null>(null)
  const [createInput, setCreateInput] = useState("")

  // The name that waits for the server. The input keeps it until the label list
  // contains it, so that an error loses nothing.
  const [pendingName, setPendingName] = useState<string | null>(null)
  const { isConnected } = useSocket()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  useEvent(EVENTS.LABEL.ERROR as any, () => setPendingName(null))
  if (pendingName !== null) {
    const created = labels.some((label) => label.name === pendingName)
    if (created && createInput.trim() === pendingName) setCreateInput("")
    if (created || !isConnected) setPendingName(null)
  }

  const createLabel = () => {
    const name = createInput.trim()
    if (!name || name === pendingName) return
    // A name that is already listed gets an error, never a confirmation.
    const exists = labels.some((label) => label.name === name)
    if (handleCreateLabel(name) && !exists) setPendingName(name)
  }

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    createLabel()
  }

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-4 pb-4">
        <PageHeader
          title={t("manager:tabs.labels")}
          note={t("manager:labels.description")}
        />

        {/* Enter creates; the button sits in the footer (design.md D14). */}
        <form onSubmit={handleCreateSubmit} className="flex shrink-0">
          <Input
            value={createInput}
            onChange={(e) => setCreateInput(e.target.value)}
            placeholder={t("manager:labels.namePlaceholder")}
            className="min-w-0 flex-1"
            autoFocus
          />
        </form>

        {hasLabels ? (
          <div className={`flex flex-1 flex-col overflow-auto ${rowListClass}`}>
            {labels.map((label) => {
              const actions: ListRowAction[] = [
                {
                  key: "edit",
                  icon: SquarePen,
                  label: t("manager:labels.editLabel"),
                  onClick: () => setPendingEditLabel(label),
                  title: t("manager:labels.editLabel"),
                },
                {
                  key: "delete",
                  icon: Trash2,
                  label: t("manager:labels.deleteLabel"),
                  destructive: true,
                  onClick: () => setPendingDeleteLabel(label),
                  title: t("manager:labels.deleteLabel"),
                },
              ]
              return (
                <ListRow
                  key={label.id}
                  title={
                    <>
                      <span
                        aria-hidden
                        className="mr-3 inline-block size-6 rounded-sm border-2 border-hairline align-middle"
                        style={{
                          backgroundColor: `var(--label-${label.color}, var(--label-gray))`,
                        }}
                      />
                      {label.name}
                    </>
                  }
                  actions={actions}
                />
              )
            })}
          </div>
        ) : (
          <EmptyState icon={Tags} headline={t("manager:labels.emptyState")} />
        )}

        <EditLabelDialog
          label={pendingEditLabel}
          onClose={() => setPendingEditLabel(null)}
          onUpdate={handleUpdateLabel}
        />

        {/* Delete Label Dialog */}
        <AlertDialog
          open={pendingDeleteLabel !== null}
          onOpenChange={(open) => {
            if (!open) {
              setPendingDeleteLabel(null)
            }
          }}
          title={t("manager:labels.deleteTitle")}
          description={t("manager:labels.deleteConfirm", {
            name: pendingDeleteLabel?.name ?? "",
          })}
          confirmLabel={t("common:delete")}
          onConfirm={handleDeleteLabel}
        />
      </div>

      <ActionFooterCompact
        instanceId="labels"
        actions={[
          {
            key: "labels-create",
            iconName: "Plus",
            intent: "primary",
            label: t("manager:labels.create"),
            disabled: !createInput.trim() || createInput.trim() === pendingName,
            disabledReason: t(
              createInput.trim() ? "manager:reasons.busy" : "manager:reasons.name",
            ),
            onClick: createLabel,
          },
        ]}
      />
    </>
  )
}

export default ConfigLabels
