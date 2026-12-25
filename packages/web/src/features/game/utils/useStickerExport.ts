/**
 * useStickerExport — turns a laid-out <TrophySticker> capture node into a PNG
 * Blob (via modern-screenshot's SVG-foreignObject rasterizer, which survives
 * Tailwind v4 oklch) and runs the cross-platform SHARE WATERFALL.
 *
 * modern-screenshot is imported LAZILY (dynamic `import()`), never statically —
 * it is a sizeable rasterizer and only needed when the user actually shares.
 *
 * Share waterfall (exact order):
 *   L1 — Web Share with files: if `navigator.canShare?.({ files: [file] })`,
 *        call `navigator.share({ files: [file] })` with NO text/title (iOS
 *        WhatsApp drops the image when text + files are combined).
 *   L2 — Desktop clipboard: `navigator.clipboard.write([new ClipboardItem({
 *        "image/png": <Promise<Blob>> })])` — the Blob PROMISE is passed
 *        synchronously so Safari's user-gesture requirement is satisfied.
 *   L3 — Universal download: an <a download> object-URL. ALWAYS works, including
 *        non-secure contexts (bare-IP LAN over http) where canShare/clipboard
 *        are absent. iOS Safari ignores `download` on object/blob URLs (it opens
 *        the blob in a new tab instead of saving), so on iOS the Blob is read to
 *        a data: URL which the `download` anchor honours in the same tab.
 *
 * Non-secure-context handling: `navigator.canShare` and `navigator.clipboard`
 * are undefined on http origins, so the waterfall short-circuits straight to the
 * download fallback — which never depends on a secure context.
 */

import { useCallback, useRef, useState } from "react"

/** How the share request was ultimately satisfied. */
export type ShareOutcome = "shared" | "copied" | "downloaded"

export interface ExportStickerOptions {
  /** PNG device-pixel multiplier. Spec default: 2 (540px logical → 1080px). */
  pixelRatio?: number
  /** Opaque background fallback so transparency never yields a black PNG. */
  backgroundColor?: string
  /** Download filename (sans extension). */
  fileName?: string
  /** Skip L1 web-share (e.g. force the download path from a "save image" button). */
  forceDownload?: boolean
}

export interface UseStickerExportApi {
  /** True while rasterizing / sharing — drive a "Dein Sticker wird erstellt" state. */
  isExporting: boolean
  /** Last error, if the most recent export threw (e.g. tainted canvas). */
  error: Error | null
  /**
   * Rasterize `node` to a PNG Blob and run the share waterfall.
   * Resolves with how it was satisfied; rejects only if every tier failed.
   */
  exportSticker: (
    node: HTMLElement,
    options?: ExportStickerOptions,
  ) => Promise<ShareOutcome>
  /**
   * Two-tap helper (generate-then-share): rasterize now (tap 1, while the node
   * is mounted/visible) and stash the Blob; `shareGenerated()` (tap 2) then runs
   * the waterfall against the cached Blob inside a fresh user gesture. Useful
   * where capture is slow and Safari would otherwise lose the gesture.
   */
  generateSticker: (
    node: HTMLElement,
    options?: ExportStickerOptions,
  ) => Promise<Blob>
  shareGenerated: (options?: ExportStickerOptions) => Promise<ShareOutcome>
  /** True once `generateSticker` has produced a Blob ready for `shareGenerated`. */
  hasGenerated: boolean
}

const DEFAULT_FILE_NAME = "razzoozle-trophy"

function useStickerExport(): UseStickerExportApi {
  const [isExporting, setIsExporting] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const [hasGenerated, setHasGenerated] = useState(false)

  // Cached Blob + the options it was generated with (for the two-tap pattern).
  const generatedRef = useRef<{
    blob: Blob
    options?: ExportStickerOptions
    share: typeof import("./stickerExport").runShareWaterfall
  } | null>(null)

  const exportSticker = useCallback(
    async (
      node: HTMLElement,
      options?: ExportStickerOptions,
    ): Promise<ShareOutcome> => {
      setIsExporting(true)
      setError(null)
      try {
        const { rasterize, runShareWaterfall } = await import("./stickerExport")
        const blob = await rasterize(node, options)
        return await runShareWaterfall(
          blob,
          options?.fileName ?? DEFAULT_FILE_NAME,
          options?.forceDownload ?? false,
        )
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err))
        // A user-cancelled share is not a real failure — surface it but don't toast.
        if (e.name !== "AbortError") setError(e)
        throw e
      } finally {
        setIsExporting(false)
      }
    },
    [],
  )

  const generateSticker = useCallback(
    async (
      node: HTMLElement,
      options?: ExportStickerOptions,
    ): Promise<Blob> => {
      setIsExporting(true)
      setError(null)
      try {
        const { rasterize, runShareWaterfall } = await import("./stickerExport")
        const blob = await rasterize(node, options)
        generatedRef.current = { blob, options, share: runShareWaterfall }
        setHasGenerated(true)
        return blob
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err))
        setError(e)
        throw e
      } finally {
        setIsExporting(false)
      }
    },
    [],
  )

  const shareGenerated = useCallback(
    async (options?: ExportStickerOptions): Promise<ShareOutcome> => {
      const cached = generatedRef.current
      if (!cached) {
        throw new Error("No sticker generated yet — call generateSticker first")
      }
      const merged = { ...cached.options, ...options }
      setIsExporting(true)
      setError(null)
      try {
        return await cached.share(
          cached.blob,
          merged.fileName ?? DEFAULT_FILE_NAME,
          merged.forceDownload ?? false,
        )
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err))
        if (e.name !== "AbortError") setError(e)
        throw e
      } finally {
        setIsExporting(false)
      }
    },
    [],
  )

  return {
    isExporting,
    error,
    exportSticker,
    generateSticker,
    shareGenerated,
    hasGenerated,
  }
}

export default useStickerExport
