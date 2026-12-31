import { useMotionReduced } from "@razzoozle/web/features/theme/preferences"
import { type ReactNode, useEffect, useState } from "react"
import { type GestureName, gestureArt } from "./art/gesture"
import { CharacterArt } from "./CharacterArt"

interface Props {
  name: GestureName
  /** Id of the confirmed change of state. The gesture plays once for each. */
  eventKey: string | number
  className?: string
  fallback?: ReactNode
}

/** Raz and Zoo move once, then stand still. Nothing in the game may wait for it. */
export function CharacterGesture({ name, eventKey, className, fallback }: Props) {
  const reduced = useMotionReduced()
  // React writes the markup again, and so restarts the gesture, for every new object.
  const [loaded, setLoaded] = useState<{ name: GestureName; markup?: { __html: string } }>()
  const current = loaded?.name === name ? loaded : undefined

  useEffect(() => {
    if (reduced) return
    let active = true
    gestureArt[name].load().then(
      (file) => { if (active) setLoaded({ name, markup: { __html: file.default } }) },
      () => { if (active) setLoaded({ name }) },
    )
    return () => { active = false }
  }, [name, reduced])

  const { still, ratio } = gestureArt[name]
  if (reduced || (current && !current.markup)) {
    return <CharacterArt src={still} ratio={ratio} className={className} fallback={fallback} />
  }
  return (
    <div
      key={`${name}:${eventKey}`}
      aria-hidden="true"
      className={className}
      style={{ aspectRatio: ratio }}
      dangerouslySetInnerHTML={current?.markup}
    />
  )
}
