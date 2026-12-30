import { expect, it } from "vitest"
import { mediaSearchFilter } from "./acceptedMedia"

const readsOf = (query: string) => {
  let reads = 0
  const tracked = new Proxy(Object(query), {
    get(target, prop, receiver) {
      if (typeof prop === "string") reads += 1
      const value = Reflect.get(target, prop, receiver)
      return typeof value === "function" ? value.bind(target) : value
    },
  }) as unknown as string
  return { tracked, get reads() { return reads } }
}

it("leere Mediensuche liest keinen Dateinamen", () => {
  const filter = mediaSearchFilter("")
  const item = {
    get filename(): string {
      throw new Error("filename")
    },
    category: "image",
  }
  expect(filter(item)).toBe(true)
})

it("geschuetzter Bindestrich findet die Datei BED Kurs.png", () => {
  // U+2011: the base fold only splits ASCII hyphens, so this query misses the file there.
  const filter = mediaSearchFilter("BED\u2011Kurs")
  expect(filter({ filename: "BED Kurs.png", category: "image" })).toBe(true)
})

it("findet die Datei auch mit Endung und Kennung", () => {
  const item = { filename: "foto-2026-76b9beec.webp", category: "questions" }
  for (const query of ["foto-2026-76b9beec.webp", "76b9beec", "webp"]) {
    expect(mediaSearchFilter(query)(item), query).toBe(true)
  }
})

it("normalisiert die Suchanfrage einmal pro Filter", () => {
  const query = readsOf("bild")
  const filter = mediaSearchFilter(query.tracked)
  const built = query.reads
  expect(built).toBeGreaterThan(0)
  expect(filter({ filename: "bild.png", category: "image" })).toBe(true)
  expect(filter({ filename: "anderes.png", category: "audio" })).toBe(false)
  expect(query.reads).toBe(built)
})
