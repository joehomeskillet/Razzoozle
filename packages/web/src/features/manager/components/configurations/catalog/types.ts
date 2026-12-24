import type { CatalogEntry } from "@razzoozle/common/types/catalog"

export type { CatalogEntry }

export type CatalogModalMode = "add" | "edit"

export interface CatalogQuestionFormProps {
  mode: CatalogModalMode
  editingEntry: CatalogEntry | null
  tagsValue: string
  onTagsChange: (value: string) => void
  onClose: () => void
  /** Locks the save operation; false while one is still running. */
  onSaveStart: (mode: CatalogModalMode) => boolean
  saving: boolean
  selectedLabelIds: number[]
  labelsChanged: boolean
  onLabelIdsChange: (ids: number[]) => void
}

export interface CatalogQuestionModalProps {
  open: boolean
  mode: CatalogModalMode
  editingEntry: CatalogEntry | null
  onClose: () => void
  /** Locks the save operation; false while one is still running. */
  onSaveStart: (mode: CatalogModalMode) => boolean
  saving: boolean
}
