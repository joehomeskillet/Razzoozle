import clsx from "clsx"
import type QRCodeStyling from "qr-code-styling"
import type { Options } from "qr-code-styling"
import rendererUrl from "qr-code-styling/lib/qr-code-styling.js?url"
import { useEffect, useMemo, useRef, useState } from "react"
import { brandAssets } from "../../../../design.tokens.json"

interface Props {
  value: string
  size: number
  className?: string
  /** true: the code is drawn. false: it did not load, the address stands for it. */
  onDraw?: (drawn: boolean) => void
}

const RETRY_MS = 5_000
const HANGING_MS = 10_000
const ink = brandAssets.ink.$value

/**
 * The library is a classic script that sets a global. Unlike a failed import(),
 * which the browser keeps until the page reloads, a script can be requested again.
 * Fetch the bytes first so that the network request can be cancelled.
 */
const loadRenderer = async (attempt: number, signal: AbortSignal) => {
  const renderer = () =>
    (window as { QRCodeStyling?: typeof QRCodeStyling }).QRCodeStyling
  const loaded = renderer()
  if (loaded) return loaded

  const url = attempt > 1 ? `${rendererUrl}?attempt=${attempt}` : rendererUrl
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error("QR renderer unavailable")
  const source = await response.blob()
  if (signal.aborted) throw signal.reason

  return new Promise<typeof QRCodeStyling>((resolve, reject) => {
    const script = document.createElement("script")
    const sourceUrl = URL.createObjectURL(source)
    const settle = () => {
      signal.removeEventListener("abort", settle)
      script.onload = null
      script.onerror = null
      script.remove()
      URL.revokeObjectURL(sourceUrl)
      const Renderer = renderer()
      if (Renderer && !signal.aborted) resolve(Renderer)
      else reject(new Error("QR renderer unavailable"))
    }
    signal.addEventListener("abort", settle, { once: true })
    script.src = sourceUrl
    script.onload = settle
    script.onerror = settle
    document.head.append(script)
  })
}

/**
 * On-brand QR code (qr-code-styling). Players SCAN this to join, so
 * scannability beats flair: fixed ink dots and corners
 * on a solid white background give strong
 * contrast regardless of configured theme colors, error-correction level "M",
 * no center logo.
 *
 * The QRCodeStyling instance is created once (per mount), appended to a
 * container div, then `.update()`d whenever the value or size changes —
 * matching the imperative lifecycle the library expects.
 *
 * Until the code has been drawn, the value is shown as text.
 */
const QRCode = ({ value, size, className, onDraw }: Props) => {
  const ref = useRef<HTMLDivElement>(null)

  const options = useMemo<Options>(
    () => ({
      type: "svg",
      width: size,
      height: size,
      data: value,
      margin: 4,
      qrOptions: { errorCorrectionLevel: "M" },
      dotsOptions: { type: "rounded", color: ink },
      backgroundOptions: { color: "white" },
      cornersSquareOptions: {
        type: "extra-rounded",
        color: ink,
      },
      cornersDotOptions: { color: ink },
    }),
    [value, size],
  )

  const qr = useRef<QRCodeStyling | null>(null)
  const latestOptions = useRef(options)
  const [drawn, setDrawn] = useState(false)

  useEffect(() => {
    const container = ref.current
    if (!container) return

    let mounted = true
    let attempts = 0
    let request: AbortController | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    const load = async () => {
      if (qr.current || request) return
      attempts += 1
      clearTimeout(retry)
      const current = new AbortController()
      request = current
      retry = setTimeout(() => current.abort(), HANGING_MS)
      try {
        const Renderer = await loadRenderer(attempts, current.signal)
        if (!mounted) return
        const instance = new Renderer(latestOptions.current)
        instance.append(container)
        qr.current = instance
        setDrawn(true)
        onDraw?.(true)
        return
      } catch {
        // Keep the address visible while the renderer is unavailable.
      } finally {
        clearTimeout(retry)
        request = undefined
      }
      if (!mounted) return
      onDraw?.(false)
      if (current.signal.aborted) void load()
      else retry = setTimeout(load, RETRY_MS)
    }
    void load()
    window.addEventListener("online", load)
    return () => {
      mounted = false
      request?.abort()
      clearTimeout(retry)
      window.removeEventListener("online", load)
      qr.current = null
      container.replaceChildren()
    }
  }, [])

  useEffect(() => {
    latestOptions.current = options
    qr.current?.update(options)
  }, [options])

  return (
    <div
      className={clsx("relative", className)}
      // `size` is the upper bound: narrow containers scale the code down. In rem, so
      // that it grows with the type on a 4K beamer.
      style={{ width: `${size / 16}rem`, maxWidth: "100%", height: "auto", aspectRatio: 1 }}
    >
      <div ref={ref} className="[&>svg]:block [&>svg]:h-auto [&>svg]:w-full" />
      {!drawn && (
        <p className="absolute inset-0 flex items-center justify-center text-center text-sm font-bold break-all text-field-ink">
          {value}
        </p>
      )}
    </div>
  )
}

export default QRCode
