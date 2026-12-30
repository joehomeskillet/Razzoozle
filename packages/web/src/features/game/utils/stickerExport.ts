import type { ExportStickerOptions, ShareOutcome } from "./useStickerExport"

// modern-screenshot's domToBlob options (subset we use). Typed locally so this
// file does not statically depend on the package's types.
interface DomToBlobOptions {
  scale?: number
  backgroundColor?: string
  width?: number
  height?: number
  type?: string
  quality?: number
}

type DomToBlob = (
  node: HTMLElement,
  options?: DomToBlobOptions,
) => Promise<Blob>

const DEFAULT_PIXEL_RATIO = 2

/** Lazy, memoized loader for modern-screenshot's domToBlob. */
let _domToBlob: Promise<DomToBlob> | null = null
function loadDomToBlob(): Promise<DomToBlob> {
  if (!_domToBlob) {
    _domToBlob = import("modern-screenshot").then(
      (m) => (m as { domToBlob: DomToBlob }).domToBlob,
    )
  }
  return _domToBlob
}

// iOS Safari (incl. iPadOS pretending to be desktop) — ignores `download` on
//  blob:/object URLs and opens them in a new tab instead of saving.
function isIosSafari(): boolean {
  if (typeof navigator === "undefined") return false
  const ua = navigator.userAgent
  const isIos =
    /iP(ad|hone|od)/.test(ua) ||
    // iPadOS 13+ reports as Mac but has touch points.
    (navigator.platform === "MacIntel" &&
      typeof navigator.maxTouchPoints === "number" &&
      navigator.maxTouchPoints > 1)
  const isSafari = /^((?!chrome|android|crios|fxios|edgios).)*safari/i.test(ua)
  return isIos && isSafari
}

/** Reads a Blob to a `data:` URL (used for the iOS Safari download path). */
function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error ?? new Error("FileReader failed"))
    reader.readAsDataURL(blob)
  })
}

/** Triggers a same-tab download via an `<a download>` for the given URL. */
function clickDownloadAnchor(url: string, downloadName: string): void {
  const a = document.createElement("a")
  a.href = url
  a.download = downloadName
  a.rel = "noopener"
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/**
 * L3 — universal download. Works in every context, secure or not.
 * Desktop/Android use an object-URL `<a download>`. iOS Safari ignores
 * `download` on object URLs (it opens a new tab), so there we read the Blob to a
 * `data:` URL, which the `download` anchor honours in the same tab.
 */
async function downloadBlob(blob: Blob, fileName: string): Promise<void> {
  const downloadName = fileName.endsWith(".png") ? fileName : `${fileName}.png`

  if (isIosSafari()) {
    const dataUrl = await blobToDataUrl(blob)
    clickDownloadAnchor(dataUrl, downloadName)
    return
  }

  const url = URL.createObjectURL(blob)
  clickDownloadAnchor(url, downloadName)
  // Revoke on the next tick so the navigation/download has grabbed the URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Runs the L1 → L2 → L3 waterfall against an already-rasterized Blob.
 * The Blob promise for clipboard is passed synchronously (Safari gesture quirk).
 */
export async function runShareWaterfall(
  blob: Blob,
  fileName: string,
  forceDownload: boolean,
): Promise<ShareOutcome> {
  const downloadName = fileName.endsWith(".png") ? fileName : `${fileName}.png`
  const file = new File([blob], downloadName, { type: "image/png" })

  // L1 — Web Share with files (mobile / PWA). NO text/title (iOS WhatsApp quirk).
  if (
    !forceDownload &&
    typeof navigator !== "undefined" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [file] }) &&
    typeof navigator.share === "function"
  ) {
    try {
      await navigator.share({ files: [file] })
      return "shared"
    } catch (err) {
      // User cancelled — respect it, do NOT fall through to download/clipboard.
      if (err instanceof Error && err.name === "AbortError") {
        throw err
      }
      // Any other share failure falls through to clipboard / download.
    }
  }

  // L2 — Desktop clipboard. Pass the Blob PROMISE synchronously (Safari gesture).
  if (
    !forceDownload &&
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === "function" &&
    typeof ClipboardItem !== "undefined"
  ) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": Promise.resolve(blob) }),
      ])
      return "copied"
    } catch {
      // Fall through to the universal download.
    }
  }

  // L3 — universal download (also the only path on non-secure / bare-IP LAN).
  await downloadBlob(blob, downloadName)
  return "downloaded"
}

/** Rasterizes `node` → PNG Blob at the given pixelRatio (modern-screenshot). */
export async function rasterize(
  node: HTMLElement,
  options: ExportStickerOptions | undefined,
): Promise<Blob> {
  const domToBlob = await loadDomToBlob()
  // A snapshot taken before Rubik is there shifts the layout. The text picks the
  // subsets; a font that cannot load leaves the fallback. domToBlob embeds it on
  // its own: a preferredFormat would drop the variable font ("woff2-variations").
  await document.fonts?.load("700 40px Rubik Variable", node.textContent || undefined).catch(() => undefined)
  return domToBlob(node, {
    scale: options?.pixelRatio ?? DEFAULT_PIXEL_RATIO,
    backgroundColor: options?.backgroundColor,
    type: "image/png",
  })
}
