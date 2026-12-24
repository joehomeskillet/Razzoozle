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
}

/** Full template with questions, returned by GET /api/templates/:id */
export type TemplateFull = TemplateMeta & {
  questions: Question[]
}

/** Body for POST /api/templates and PUT /api/templates/:id (without fromQuizId) */
export type TemplateWriteBody = {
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

/** Error thrown by template REST calls, preserving backend `errors:*` i18n keys. */
export class TemplateApiError extends Error {
  readonly key?: string

  constructor(message: string, key?: string) {
    super(message)
    this.name = "TemplateApiError"
    this.key = key
  }
}

/** Resolve a caught template API error to a localized message via `t`. */
export const formatTemplateApiError = (
  err: unknown,
  t: (key: string) => string,
  fallbackKey: string,
): string => {
  if (err instanceof TemplateApiError && err.key) {
    return t(err.key)
  }
  if (err instanceof Error && err.message) {
    return err.message.startsWith("errors:") ? t(err.message) : err.message
  }
  return t(fallbackKey)
}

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
export const listTemplates = async (): Promise<TemplateMeta[]> => {
  const response = await fetchWithAuth("/api/templates")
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
  const response = await fetchWithAuth(`/api/templates/${encodeURIComponent(id)}`)
  if (!response.ok) {
    await throwTemplateApiError(response, "Failed to get template")
  }
  return response.json()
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
): Promise<TemplateFull> => {
  const response = await fetchWithAuth(`/api/templates/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    await throwTemplateApiError(response, "Failed to update template")
  }
  return response.json()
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
