/** Attach the revision token only when the server sent one. */
export function withExpectedUpdatedAt<T extends object>(
  payload: T,
  updatedAt: string | undefined,
): T & { expectedUpdatedAt?: string } {
  if (!updatedAt) return payload
  return { ...payload, expectedUpdatedAt: updatedAt }
}
