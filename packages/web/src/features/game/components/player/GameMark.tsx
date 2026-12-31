import { zeichenArt } from "@razzoozle/web/features/characters/art/zeichen"
import clsx from "clsx"

const signs = { streak: "flamme", up: "auf", down: "ab" } as const

export interface GameMarkProps {
  kind: keyof typeof signs
  monochrome?: boolean
  className?: string
}

/** The accompanying text or number supplies the accessible meaning. */
export function GameMark({ kind, monochrome = false, className = "size-7" }: GameMarkProps) {
  const key = signs[kind]
  const classes = clsx("inline-block shrink-0", className)
  if (monochrome) {
    const mask = `url("${zeichenArt[`form-${key}`]}") center / contain no-repeat`
    return <span aria-hidden className={clsx(classes, "bg-current")} style={{ mask, WebkitMask: mask }} />
  }
  return <img alt="" className={classes} src={zeichenArt[key]} decoding="async" />
}
