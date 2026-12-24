import type { CatalogEntry } from "@razzoozle/common/types/catalog"
import type { Question } from "@razzoozle/common/types/game"

export type { CatalogEntry }

export type CatalogModalMode = "add" | "edit"

export interface CatalogSaveRequest {
  /** The entry being edited; absent for a new one. */
  entryId?: string
  question: Question
  /** Labels to assign once the entry is saved; absent when unchanged. */
  labelIds?: number[]
}

export interface CatalogQuestionFormProps {
  mode: CatalogModalMode
  editingEntry: CatalogEntry | null
  tagsValue: string
  onTagsChange: (value: string) => void
  onClose: () => void
  /** Locks the save operation; false while one is still running. */
  onSaveStart: (request: CatalogSaveRequest) => boolean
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
  onSaveStart: (request: CatalogSaveRequest) => boolean
  saving: boolean
}
