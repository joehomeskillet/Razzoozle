/** Server rejects results:bulkDelete above this size. */
export const RESULTS_BULK_LIMIT = 200

export function chunkResultIds(
  ids: string[],
  limit = RESULTS_BULK_LIMIT,
): string[][] {
  const chunks: string[][] = []
  for (let index = 0; index < ids.length; index += limit) {
    chunks.push(ids.slice(index, index + limit))
  }
  return chunks
}
