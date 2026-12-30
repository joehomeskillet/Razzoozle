import { MEDIA_UPLOAD_MAX_BYTES } from "@razzoozle/common/constants"

/** Longest edge of an uploaded picture, in pixels. */
export const MAX_PICTURE_EDGE = 2560
/** Below this a picture is no longer worth showing on a projector. */
const MIN_EDGE = 640

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/webp": "webp", "image/png": "png" }

const load = (file: File) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error("The picture cannot be read"))
    }
    image.src = url
  })

const isTransparent = (context: CanvasRenderingContext2D, width: number, height: number) => {
  const { data } = context.getImageData(0, 0, width, height)
  for (let alpha = 3; alpha < data.length; alpha += 4) if (data[alpha] < 255) return true
  return false
}

const encode = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture cannot be written"))), type, 0.85)
  })

const draw = async (file: File, image: HTMLImageElement, canvas: HTMLCanvasElement, edge: number) => {
  const scale = edge / Math.max(image.naturalWidth, image.naturalHeight)
  const width = Math.max(1, Math.round(image.naturalWidth * scale))
  const height = Math.max(1, Math.round(image.naturalHeight * scale))
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext("2d")
  if (!context) throw new Error("No canvas")
  context.imageSmoothingQuality = "high"
  context.drawImage(image, 0, 0, width, height)
  const transparent = file.type !== "image/jpeg" && isTransparent(context, width, height)
  return { blob: await encode(canvas, transparent ? "image/webp" : "image/jpeg"), width, height }
}

/** Draws the picture smaller until this browser can write it and it fits into an upload. */
const redraw = async (file: File, image: HTMLImageElement) => {
  const canvas = document.createElement("canvas")
  let edge = Math.min(Math.max(image.naturalWidth, image.naturalHeight), MAX_PICTURE_EDGE)
  try {
    do {
      // An old device may lack the memory for this size, but not for the next.
      const drawn = await draw(file, image, canvas, edge).catch(() => undefined)
      if (drawn && drawn.blob.size <= MEDIA_UPLOAD_MAX_BYTES) {
        const { blob, width, height } = drawn
        // Safari writes PNG where it cannot write WebP, so the name follows the result.
        const name = `${file.name.replace(/\.[^.]*$/, "")}.${EXTENSIONS[blob.type]}`
        return { file: new File([blob], name, { type: blob.type }), width, height, shrunk: true }
      }
      edge = Math.floor(edge * 0.75)
    } while (edge >= MIN_EDGE)
  } finally {
    // iOS counts the canvas against its limit until it is collected.
    canvas.width = 0
    canvas.height = 0
  }
}

/**
 * Brings a picture over 2560 pixels or 8 MB down to what an upload takes.
 * One that this browser cannot make smaller comes back as it is, with its size.
 * One that it cannot even read has no size.
 */
export async function shrinkImage(
  file: File,
): Promise<{ file: File; width: number; height: number; shrunk: boolean }> {
  const image = await load(file).catch(() => undefined)
  if (!image) return { file, width: 0, height: 0, shrunk: false }

  const { naturalWidth: width, naturalHeight: height } = image
  const original = { file, width, height, shrunk: false }
  if (Math.max(width, height) <= MAX_PICTURE_EDGE && file.size <= MEDIA_UPLOAD_MAX_BYTES) return original
  return (await redraw(file, image)) ?? original
}
