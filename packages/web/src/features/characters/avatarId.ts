// These names and the order of the part numbers are permanent in saved games.
// Keep the join route independent of the drawing registry.
export const costumes = {
  raz: ["beanie", "bunny", "cat", "chef", "dragon", "headphones", "pirate", "punk", "robot", "snorkel", "space", "sport"],
  zoo: ["bee", "crown", "explorer", "flowers", "hero", "magic", "mushroom", "pilot", "ramen", "shark", "sleepy", "viking"],
} as const

type Figure = keyof typeof costumes
type Costume = (typeof costumes)[Figure][number]

// Keep the musical note, eye patch and lightning bolts facing their original way.
// The five-pointed stars are symmetric. None of the portraits carries lettering.
const canMirror = (costume: Costume) => !["headphones", "pirate", "punk", "sport", "hero"].includes(costume)

const roll = (count: number) => Math.floor(Math.random() * count)

export function randomFigureAvatar(figure: Figure = roll(2) ? "raz" : "zoo", costume = costumes[figure][roll(costumes[figure].length)]!) {
  const mirror = canMirror(costume) && roll(2)
  // Winking the covered eye would just repeat the straight gaze.
  const look = costume === "pirate" ? [0, 1, 2, 3, 5][roll(5)]! : roll(6)
  return `dicebear:${figure}:${costume}.b${roll(12)}.l${look}.c${roll(4)}${mirror ? ".m" : ""}`
}

export function parseFigureAvatar(id?: string) {
  if (!id?.startsWith("dicebear:")) return
  const [, figure, key, extra] = id.split(":", 4)
  if ((figure !== "raz" && figure !== "zoo") || !key || extra !== undefined) return
  const name = key.split(".", 1)[0]
  const costume = costumes[figure].find(value => value === name)
  if (!costume) return

  // Partial or future formats show the supplied portrait, just like z012.
  const parts = /^[a-z]+\.b([0-9]|1[01])\.l([0-5])\.c([0-3])(\.m)?$/u.exec(key)
  const variant = parts && (!parts[4] || canMirror(costume))
    ? { background: Number(parts[1]), look: Number(parts[2]), color: Number(parts[3]), mirror: Boolean(parts[4]) }
    : undefined
  return { figure, costume, variant } as const
}
