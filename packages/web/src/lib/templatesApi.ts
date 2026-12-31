import type { Question } from "@razzoozle/common/types/game"
import { fetchWithAuth } from "./api"

/** Template metadata returned by GET /api/templates */
export type TemplateMeta = {
  id: string
  category: string
  name: string
  description: string
  tags: string[]
  questionCount: number
  revision?: string
  /** Last change in milliseconds since 1970; listing only. */
  updatedAt?: number
}

/** Full template with questions, returned by GET /api/templates/:id */
export type TemplateFull = TemplateMeta & {
  cover?: string
  questions: Question[]
  etag?: string
}

/** Body for POST /api/templates and PUT /api/templates/:id (without fromQuizId) */
export type TemplateWriteBody = {
  cover?: string | null
  name: string
  category: string
  description: string
  tags: string[]
  questions: Question[]
}

/** Body for POST /api/templates (with optional fromQuizId) */
export type TemplateCreateBody = TemplateWriteBody & {
  fromQuizId?: string
}

// The editor sends the revision it loaded in this tab, including on repeat saves.
const revisions = new Map<string, string>()

/** Error thrown by template REST calls, preserving backend `errors:*` i18n keys. */
export class TemplateApiError extends Error {
  readonly key?: string

  constructor(message: string, key?: string) {
    super(message)
    this.name = "TemplateApiError"
    this.key = key
  }
}

/**
 * Localized message for a caught template API error. Raw API text is English and
 * never shown; without a translated `errors:*` key the fallback applies.
 */
export const formatTemplateApiError = (
  err: unknown,
  t: (keys: string[]) => string,
  fallbackKey: string,
): string =>
  t(
    err instanceof TemplateApiError && err.key
      ? [err.key, fallbackKey]
      : [fallbackKey],
  )

const throwTemplateApiError = async (
  response: Response,
  fallbackPrefix: string,
): Promise<never> => {
  const text = (await response.text()).trim()
  if (text.startsWith("errors:")) {
    throw new TemplateApiError(text, text)
  }
  throw new TemplateApiError(text ? `${fallbackPrefix}: ${text}` : fallbackPrefix)
}

/**
 * List all templates (metadata only).
 * GET /api/templates
 */
export const listTemplates = async (): Promise<(TemplateMeta & { canUse: boolean })[]> => {
  const response = await fetchWithAuth("/api/templates", {
    headers: { "X-Template-Revisions": "1" },
  })
  if (!response.ok) {
    await throwTemplateApiError(response, "Failed to list templates")
  }
  return response.json()
}

/**
 * Get a single template with its questions.
 * GET /api/templates/:id
 */
export const getTemplate = async (id: string): Promise<TemplateFull> => {
  const response = await fetchWithAuth(`/api/templates/${encodeURIComponent(id)}`, { cache: "no-store" })
  if (!response.ok) {
    await throwTemplateApiError(response, "Failed to get template")
  }
  const template: TemplateFull = await response.json()
  const revision = response.headers.get("ETag")
  if (revision) revisions.set(id, revision)
  else revisions.delete(id)
  return { ...template, etag: revision ?? undefined }
}

/**
 * Create a new template. Requires admin role.
 * POST /api/templates
 */
export const createTemplate = async (
  body: TemplateCreateBody,
): Promise<TemplateFull> => {
  const response = await fetchWithAuth("/api/templates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    await throwTemplateApiError(response, "Failed to create template")
  }
  return response.json()
}

/**
 * Update an existing template. Requires admin role.
 * PUT /api/templates/:id
 */
export const updateTemplate = async (
  id: string,
  body: TemplateWriteBody,
  revision: string | null | undefined = revisions.get(id),
): Promise<TemplateFull> => {
  // An explicit null means the editor cannot prove which version it changed.
  // An empty revision replaces whatever is stored, after the user agreed to that.
  if (revision === null) throw new TemplateApiError("errors:quizz.conflict", "errors:quizz.conflict")
  const response = await fetchWithAuth(`/api/templates/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...(revision && { "If-Match": revision }) },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    await throwTemplateApiError(response, "Failed to update template")
  }
  const savedRevision = response.headers.get("ETag")
  if (savedRevision && (!revision || revisions.get(id) === revision)) revisions.set(id, savedRevision)
  return { ...await response.json(), etag: savedRevision ?? undefined }
}

/**
 * Delete a template. Requires admin role.
 * DELETE /api/templates/:id
 */
export const deleteTemplate = async (id: string): Promise<void> => {
  const response = await fetchWithAuth(`/api/templates/${encodeURIComponent(id)}`, {
    method: "DELETE",
  })
  if (!response.ok) {
    await throwTemplateApiError(response, "Failed to delete template")
  }
  revisions.delete(id)
}

/**
 * Create a new quiz from a template.
 * POST /api/templates/create-from
 */
export const createQuizFromTemplate = async (
  templateId: string,
  subject?: string,
): Promise<{ id: string }> => {
  const response = await fetchWithAuth("/api/templates/create-from", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      templateId,
      ...(subject && { subject }),
    }),
  })
  if (!response.ok) {
    await throwTemplateApiError(response, "Failed to create quiz from template")
  }
  return response.json()
}
