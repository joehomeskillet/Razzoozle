import type { CatalogEntry } from "@razzoozle/common/types/catalog"
import type { Question } from "@razzoozle/common/types/game"

export type { CatalogEntry }

export type CatalogModalMode = "add" | "edit"

export interface CatalogSaveRequest {
  /** The entry being edited; absent for a new one. */
  entryId?: string
  question: Question
  tags?: string[]
  /** Labels to assign once the entry is saved; absent when unchanged. */
  labelIds?: number[]
}

export interface CatalogQuestionFormProps {
  mode: CatalogModalMode
  editingEntry: CatalogEntry | null
  tagsValue: string
  onTagsChange: (value: string) => void
  onClose: () => void
  onSaveStart: (request: CatalogSaveRequest) => void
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
  onSaveStart: (request: CatalogSaveRequest) => void
  saving: boolean
}
