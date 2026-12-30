export async function loadHtmlImage(src: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  if (signal?.aborted) throw signal.reason
  const img = new Image()
  img.decoding = "async"
  img.crossOrigin = "anonymous"
  let abort: (() => void) | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      abort = () => {
        img.removeAttribute("src")
        resolve()
      }
      signal?.addEventListener("abort", abort)
      img.onload = () => resolve()
      img.onerror = () => reject(new Error("Image decode failed"))
      img.src = src
    })
    if (signal?.aborted) throw signal.reason
    return img
  } finally {
    if (abort) signal?.removeEventListener("abort", abort)
    img.onload = null
    img.onerror = null
  }
}
