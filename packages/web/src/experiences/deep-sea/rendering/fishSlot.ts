/**
 * Fish slot — per-player Graphics ensemble + edge-triggered reaction FX
 * (Deep-Sea scene, visual-polish WP DS-V2). Procedural fish: teardrop body
 * (bezier, not `drawEllipse`), separate wedel-swaying tail fin, dorsal/
 * ventral fins, an eye with pupil + glint, a gill line, and a rank-tone
 * flank streak — all Graphics/Alpha, no sprites/textures/filters
 * (docs/design/visual-polish-wps.md, WP DS-V2).
 *
 * `FishReactionController` is exported so tests can spy on its trigger
 * methods (pattern: `GardenGrowthPuffController.prototype.spawn` spy in
 * GardenScene.test.ts).
 *
 * Ensemble internals (tail/back/belly/stripe/pill Graphics) are kept out of
 * the exported `FishSlot` shape — they live in a private `ensembleParts`
 * WeakMap keyed by the slot itself, so the public interface stays exactly
 * as it was (TrenchScene.ts only ever touches `.root` / `.aura` /
 * `.nameLabel` / `.reaction` / `.laneY` / the `last*` snapshot fields).
 *
 * Sprite-hydration vs. procedural: when a vendor sprite texture is provided,
 * buildFishSpriteFromTexture replaces the entire procedural body (no tail,
 * face, fins, or back-shade are drawn). Only aura, label, rank-stripe pill,
 * and name remain procedural. This avoids double-drawing: the vendor sprite
 * IS the body — no supplemental Graphics overlay. Tail movement for sprite
 * fish comes from rotating the root around a nose pivot in applyIdleSway
 * (the tail end of the sprite sweeps while the head region stays put).
 */

import { Container, Graphics, Text, Sprite } from "pixi.js"
import type { TextStyleOptions, Texture } from "pixi.js"

import type { DeepSeaPalette } from "./deepSeaPalette"
import { laneSeed } from "./fishLane"
import { createSeededRandom } from "../../_core/random"
import { displayFontSize, sharpenText } from "../../_core/display-text"
import { FALLBACK_FONT, FONT_FAMILY } from "../../_core/presenter-hud"
import { TRENCH_LOGICAL_HEIGHT, TRENCH_LOGICAL_WIDTH } from "./trenchLayers"

// ─────────────────────────────────────────────────────────────────────────
// Reaction FX — boost glide/hop, shake/sink, label bump.
// ────────────────────────────────────────────────────────────────────── 
const BOOST_DURATION_MS = 300
const SHAKE_DURATION_MS = 260
const SHAKE_AMPLITUDE = 6
const SHAKE_FREQUENCY = 0.045
const BUMP_DURATION_MS = 250
const BUMP_AMPLITUDE = 10
/** "Happy" mimic on a correct-progress boost: a brief upward hop. */
const HOP_DURATION_MS = 300
const HOP_AMPLITUDE = 9
/** "Sad" mimic on a wrong-answer flank: a brief downward sink. */
const SINK_DURATION_MS = 260
const SINK_AMPLITUDE = 7
/** Aura pulse when streak >= 3: scale from 1.0 to this max. */
const AURA_PULSE_SCALE_MAX = 1.15
/** Aura pulse duration (ms) — time for one pulse animation. */
const AURA_PULSE_DURATION_MS = 400

/** Answered-state checkmark — small cyan ✓ in the fish upper-right (static, no motion). */
const ANSWERED_CHECKMARK_SIZE = 12
const ANSWERED_CHECKMARK_STROKE_WIDTH = 2
/** Upper-right of the fish body, clear of the name label above. */
const ANSWERED_CHECKMARK_OFFSET_X = 28
const ANSWERED_CHECKMARK_OFFSET_Y = -22

/**
 * Schwelle für Label-Dichte: Spieler mit Ranking > dieser Schwelle zeigen
 * ihre Namen nicht an. Pragmatischer Ansatz: Top-N behalten Namen, dahinter
 * ist Ruhe. Keine Flackerei, weil Ranking stabil ist (Prinzip 3: Konstante).
 */
const LABEL_VISIBILITY_RANK_THRESHOLD = 12

/**
 * Per-slot edge-triggered boost glide / shake / label bump / hop / sink.
 * One instance per player slot (index-reuse, pattern: GardenScene's
 * per-plant growth-puff controllers). reducedMotion disables every
 * animation — triggers still fire (state updates), but the eased getters
 * snap straight to their target ("reducedMotion ⇒ snap + static-visible").
 */
export class FishReactionController {
  private readonly reducedMotion: boolean
  private glideFromX: number
  private glideToX: number
  private glideT = 0
  private glideActive = false
  private shakeT = 0
  private shakeActive = false
  private bumpT = 0
  private bumpActive = false
  private hopT = 0
  private hopActive = false
  private sinkT = 0
  private sinkActive = false
  private pulseT = 0
  private pulseActive = false

  constructor(reducedMotion: boolean, initialX: number) {
    this.reducedMotion = reducedMotion
    this.glideFromX = initialX
    this.glideToX = initialX
  }

  /**
   * Edge trigger: progress changed. 300ms ease-out glide toward `toX`,
   * plus a brief "happy" upward hop only when progress increased.
   */
  boost(fromX: number, toX: number, gained: boolean): void {
    this.glideFromX = fromX
    this.glideToX = toX
    this.glideT = 0
    this.glideActive = !this.reducedMotion
    this.hopT = 0
    this.hopActive = gained && !this.reducedMotion
  }

  /** Non-increase progress change (defensive) — reposition without FX. */
  snapTo(toX: number): void {
    this.glideFromX = toX
    this.glideToX = toX
    this.glideT = 0
    this.glideActive = false
  }

  /**
   * Edge trigger: lastCorrect flank to false. Brief horizontal shake plus
   * a "sad" downward sink.
   */
  shake(): void {
    this.shakeT = 0
    this.shakeActive = !this.reducedMotion
    this.sinkT = 0
    this.sinkActive = !this.reducedMotion
  }

  /** Edge trigger: rank changed. Brief upward pop of the name label. */
  bumpLabel(): void {
    this.bumpT = 0
    this.bumpActive = !this.reducedMotion
  }

  /** Edge trigger: streak >= 3. Scale pulse of the aura. */
  pulseAura(): void {
    this.pulseT = 0
    this.pulseActive = !this.reducedMotion
  }

  update(deltaMs: number): void {
    if (this.glideActive) {
      this.glideT = Math.min(BOOST_DURATION_MS, this.glideT + deltaMs)
      if (this.glideT >= BOOST_DURATION_MS) this.glideActive = false
    }
    if (this.shakeActive) {
      this.shakeT = Math.min(SHAKE_DURATION_MS, this.shakeT + deltaMs)
      if (this.shakeT >= SHAKE_DURATION_MS) this.shakeActive = false
    }
    if (this.bumpActive) {
      this.bumpT = Math.min(BUMP_DURATION_MS, this.bumpT + deltaMs)
      if (this.bumpT >= BUMP_DURATION_MS) this.bumpActive = false
    }
    if (this.hopActive) {
      this.hopT = Math.min(HOP_DURATION_MS, this.hopT + deltaMs)
      if (this.hopT >= HOP_DURATION_MS) this.hopActive = false
    }
    if (this.sinkActive) {
      this.sinkT = Math.min(SINK_DURATION_MS, this.sinkT + deltaMs)
      if (this.sinkT >= SINK_DURATION_MS) this.sinkActive = false
    }
    if (this.pulseActive) {
      this.pulseT = Math.min(AURA_PULSE_DURATION_MS, this.pulseT + deltaMs)
      if (this.pulseT >= AURA_PULSE_DURATION_MS) this.pulseActive = false
    }
  }

  /** Current eased X — the target immediately when idle/reducedMotion. */
  glideX(): number {
    if (!this.glideActive) return this.glideToX
    const lin = this.glideT / BOOST_DURATION_MS
    const eased = 1 - (1 - lin) ** 3
    return this.glideFromX + (this.glideToX - this.glideFromX) * eased
  }

  /** Where the glide ends. */
  targetX(): number {
    return this.glideToX
  }

  /** Current shake X offset — 0 when idle/reducedMotion/settled. */
  shakeOffsetX(): number {
    if (!this.shakeActive) return 0
    const lin = this.shakeT / SHAKE_DURATION_MS
    const decay = 1 - lin
    return Math.sin(this.shakeT * SHAKE_FREQUENCY) * SHAKE_AMPLITUDE * decay
  }

  /** Current label pop offset (px, upward) — 0 when idle/reducedMotion/settled. */
  bumpOffset(): number {
    if (!this.bumpActive) return 0
    const lin = this.bumpT / BUMP_DURATION_MS
    return Math.sin(lin * Math.PI) * BUMP_AMPLITUDE
  }

  /** "Happy" hop offset (px, negative = up) — 0 when idle/reducedMotion/settled. */
  hopOffsetY(): number {
    if (!this.hopActive) return 0
    const lin = this.hopT / HOP_DURATION_MS
    return -Math.sin(lin * Math.PI) * HOP_AMPLITUDE
  }

  /** "Sad" sink offset (px, positive = down) — 0 when idle/reducedMotion/settled. */
  sinkOffsetY(): number {
    if (!this.sinkActive) return 0
    const lin = this.sinkT / SINK_DURATION_MS
    return Math.sin(lin * Math.PI) * SINK_AMPLITUDE
  }

  /** Aura scale factor — pulses from 1.0 to AURA_PULSE_SCALE_MAX. */
  auraPulseScale(): number {
    if (!this.pulseActive) return 1.0
    const lin = this.pulseT / AURA_PULSE_DURATION_MS
    const pulse = Math.sin(lin * Math.PI) * (AURA_PULSE_SCALE_MAX - 1.0)
    return 1.0 + pulse
  }

  isSettled(): boolean {
    return (
      !this.glideActive &&
      !this.shakeActive &&
      !this.bumpActive &&
      !this.hopActive &&
      !this.sinkActive &&
      !this.pulseActive
    )
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Local color helpers — same tiny per-file idiom as
// flower-battle/rendering/gardenLayers.ts darkenColor/lightenColor (no
// shared export; every painter keeps its own copy by established pattern).
// ────────────────────────────────────────────────────────────────────── 
function darkenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) * factor)
  const green = Math.round(((color >> 8) & 0xff) * factor)
  const blue = Math.round((color & 0xff) * factor)
  return (red << 16) | (green << 8) | blue
}

function lightenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) + (255 - ((color >> 16) & 0xff)) * factor)
  const green = Math.round(((color >> 8) & 0xff) + (255 - ((color >> 8) & 0xff)) * factor)
  const blue = Math.round((color & 0xff) + (255 - (color & 0xff)) * factor)
  return (red << 16) | (green << 8) | blue
}
// Bioluminescent aura — soft concentric circles fading outward, not a hard disc.
// Multiple rings from inner (opaque) to outer (transparent) create a glow
// effect without filters or shape changes (perf-critical with 30 fish). 
function drawBioGlowAura(aura: Graphics, palette: DeepSeaPalette): void {
  // Inner core — visible bright center
  aura.circle(0, 0, FISH_AURA_RADIUS * 0.25)
  aura.fill({ color: palette.bioGlow, alpha: 0.5 })

  // Mid ring — gradient transition
  aura.circle(0, 0, FISH_AURA_RADIUS * 0.6)
  aura.fill({ color: palette.bioGlow, alpha: 0.2 })

  // Outer halo — soft fade edge
  aura.circle(0, 0, FISH_AURA_RADIUS)
  aura.fill({ color: palette.bioGlow, alpha: 0.06 })
}


// ─────────────────────────────────────────────────────────────────────────
// Fish ensemble — procedural Graphics, teardrop body + fins + face.
// ────────────────────────────────────────────────────────────────────── 
const FISH_BODY_WIDTH = 64
const FISH_BODY_HEIGHT = 34
const FISH_TAIL_LENGTH = 26
// Contour tone: a darkened shade of the fill it outlines, not flat ink —
// "keine schwarzen 100%-Konturen" (visual-polish checklist #5). 
const FISH_OUTLINE_ALPHA = 0.45
const FISH_OUTLINE_WIDTH = 2.5
const FISH_AURA_RADIUS = 46
const FISH_LABEL_BASE_Y = -(FISH_BODY_HEIGHT / 2) - 20
const FISH_SWAY_SPEED = 3.4
const FISH_SWAY_AMPLITUDE = 0.06
/** Tail wedel-sway — faster flick than the idle body sway, phase-offset per fish. */
const FISH_TAIL_WAG_SPEED = 3.4
const FISH_TAIL_WAG_AMPLITUDE = 0.4
const FISH_LABEL_PILL_PAD_X = 8
const FISH_LABEL_PILL_PAD_Y = 4
/** Offset nach unten für gestaffelte Labels (ungerade Player-Indizes, Prinzip 3/4 scene-quality-direction.md). */
const FISH_LABEL_STAGGER_OFFSET_Y = 30
/** Maximale Pill-Breite — Prinzip 4 (safe-zones: nichts überdeckt den Fisch). */
const FISH_LABEL_MAX_PILL_WIDTH = 120
// Rough glyph-width estimate for the pill, in em (avoids depending on canvas text
// metrics, which are not reliably available under the Node test env). 
const FISH_LABEL_CHAR_WIDTH = 10.5 / 18
const FISH_LABEL_PILL_MIN_WIDTH = 32
/** On a display the name stands beside the fish, in its own lane. */
const DISPLAY_NAME_HEIGHT = 30
const DISPLAY_NAME_GAP = 10
/** Their names are shown even where the lanes are narrower than a name. */
const TOP_RANKS = 3

const half = { w: FISH_BODY_WIDTH / 2, h: FISH_BODY_HEIGHT / 2 }

/**
 * Sprite-fish tail-wag pivot: rotate the whole fish around a point ~66% of
 * the half-width toward the nose so the tail end sweeps while the head
 * region stays roughly in place (sprite fish have no drawn tail fin).
 */
const FISH_SPRITE_TAIL_PIVOT_X = half.w * 0.66

/** Internal-only Graphics/state a slot needs beyond the public FishSlot shape. */
interface FishEnsembleParts {
  flankStripe: Graphics
  tail?: Graphics
  namePill: Graphics
  answeredCheckmark: Graphics
  tailPhase: number
  body: Container
  /** Display only: from the centre of the fish to its name. */
  nameReach?: number
  pillWidth: number
  labelKey?: string
  lastStripeRank: number
  bodyColor: number
  inkColor: number
  /** True when the fish is sprite-hydrated (no drawn tail/body/fins/face). */
  isSprite: boolean
  /** The vendor sprite (only set for sprite-hydrated slots). */
  sprite?: Sprite
}

/** Shared ensemble shape returned by both builders (procedural + sprite). */
interface FishEnsemble {
  root: Container
  aura: Graphics
  nameLabel: Text
  flankStripe: Graphics
  tail?: Graphics
  namePill: Graphics
  answeredCheckmark: Graphics
  /** Present only for sprite-hydrated slots (procedural slots leave it unset). */
  sprite?: Sprite
}

/** Private bookkeeping keyed by the slot itself — never exposed on FishSlot. */
const ensembleParts = new WeakMap<FishSlot, FishEnsembleParts>()

/** Draws the tail fin (two wedel lobes with a concave notch) at the origin. */
function drawTailFin(tail: Graphics, palette: DeepSeaPalette): void {
  const outline = darkenColor(palette.fishBody, 0.55)
  tail.moveTo(0, -half.h * 0.55)
  tail.quadraticCurveTo(-FISH_TAIL_LENGTH * 0.55, -FISH_TAIL_LENGTH * 0.75, -FISH_TAIL_LENGTH, -half.h * 0.85)
  tail.quadraticCurveTo(-FISH_TAIL_LENGTH * 0.55, 0, 0, 0)
  tail.quadraticCurveTo(-FISH_TAIL_LENGTH * 0.55, 0, -FISH_TAIL_LENGTH, half.h * 0.85)
  tail.quadraticCurveTo(-FISH_TAIL_LENGTH * 0.55, FISH_TAIL_LENGTH * 0.75, 0, half.h * 0.55)
  tail.closePath()
  tail.fill({ color: palette.fishBody })
  tail.stroke({ color: outline, width: FISH_OUTLINE_WIDTH, alpha: FISH_OUTLINE_ALPHA })
}

/** Draws the teardrop body outline (bezier, not an ellipse). */
function drawBody(body: Graphics, palette: DeepSeaPalette): void {
  const outline = darkenColor(palette.fishBody, 0.55)
  const tailX = -half.w
  const noseX = half.w * 1.05
  body.moveTo(tailX, 0)
  body.bezierCurveTo(
    tailX + half.w * 0.55, -half.h * 1.05,
    noseX - half.w * 0.6, -half.h * 1.1,
    noseX, -half.h * 0.12,
  )
  body.bezierCurveTo(
    noseX + half.w * 0.18, -half.h * 0.05,
    noseX + half.w * 0.18, half.h * 0.05,
    noseX, half.h * 0.12,
  )
  body.bezierCurveTo(
    noseX - half.w * 0.6, half.h * 1.05,
    tailX + half.w * 0.55, half.h * 0.95,
    tailX, 0,
  )
  body.closePath()
  body.fill({ color: palette.fishBody })
  body.stroke({ color: outline, width: FISH_OUTLINE_WIDTH, alpha: FISH_OUTLINE_ALPHA })
}

/** Dorsal back-shading — a darker patch tracing the top edge of the body. */
function drawBackShade(backShade: Graphics, palette: DeepSeaPalette): void {
  const back = darkenColor(palette.fishBody, 0.62)
  backShade.moveTo(-half.w * 0.55, -half.h * 0.3)
  backShade.bezierCurveTo(
    -half.w * 0.15, -half.h * 1.0,
    half.w * 0.45, -half.h * 1.0,
    half.w * 0.75, -half.h * 0.25,
  )
  backShade.bezierCurveTo(
    half.w * 0.35, -half.h * 0.55,
    -half.w * 0.15, -half.h * 0.55,
    -half.w * 0.55, -half.h * 0.3,
  )
  backShade.closePath()
  backShade.fill({ color: back, alpha: 0.55 })
}

/** Rounded belly patch — lighter token, sits low/front on the body. */
function drawBelly(belly: Graphics, palette: DeepSeaPalette): void {
  belly.ellipse(half.w * 0.15, half.h * 0.42, half.w * 0.42, half.h * 0.4)
  belly.fill({ color: palette.fishBelly, alpha: 0.9 })
}

/** Flank streak/stripe — tone derived from the fish's own body color. */
function drawFlankStripe(stripe: Graphics, bodyColor: number, rank: number): void {
  const tone =
    rank === 1
      ? lightenColor(bodyColor, 0.4)
      : rank === 2
        ? lightenColor(bodyColor, 0.18)
        : darkenColor(bodyColor, 0.82)
  stripe.moveTo(-half.w * 0.7, -half.h * 0.05)
  stripe.quadraticCurveTo(-half.w * 0.1, -half.h * 0.35, half.w * 0.55, -half.h * 0.05)
  stripe.quadraticCurveTo(-half.w * 0.1, half.h * 0.05, -half.w * 0.7, -half.h * 0.05)
  stripe.closePath()
  stripe.fill({ color: tone, alpha: 0.4 })
}

/** Dorsal fin (top) + ventral fin (bottom) — small curved wedges. */
function drawFins(fins: Graphics, palette: DeepSeaPalette): void {
  const outline = darkenColor(palette.fishBody, 0.55)
  const shade = darkenColor(palette.fishBody, 0.85)
  // Dorsal fin — apex above the back, near mid-body.
  fins.moveTo(-half.w * 0.1, -half.h * 0.85)
  fins.quadraticCurveTo(half.w * 0.05, -half.h * 1.7, half.w * 0.3, -half.h * 0.8)
  fins.quadraticCurveTo(half.w * 0.1, -half.h * 0.75, -half.w * 0.1, -half.h * 0.85)
  fins.closePath()
  fins.fill({ color: shade, alpha: 0.92 })
  fins.stroke({ color: outline, width: FISH_OUTLINE_WIDTH * 0.7, alpha: FISH_OUTLINE_ALPHA })
  // Ventral fin — small wedge under the belly, near the front.
  fins.moveTo(half.w * 0.1, half.h * 0.85)
  fins.quadraticCurveTo(half.w * 0.2, half.h * 1.45, half.w * 0.42, half.h * 0.75)
  fins.quadraticCurveTo(half.w * 0.24, half.h * 0.7, half.w * 0.1, half.h * 0.85)
  fins.closePath()
  fins.fill({ color: shade, alpha: 0.92 })
  fins.stroke({ color: outline, width: FISH_OUTLINE_WIDTH * 0.7, alpha: FISH_OUTLINE_ALPHA })
}

/** Eye (white + pupil + glint) and gill line, near the nose. */
function drawFace(face: Graphics, palette: DeepSeaPalette): void {
  const eyeX = half.w * 0.62
  const eyeY = -half.h * 0.12
  const eyeWhite = lightenColor(palette.bubble, 0.5)
  face.circle(eyeX, eyeY, half.h * 0.34)
  face.fill({ color: eyeWhite, alpha: 0.95 })
  face.circle(eyeX + half.h * 0.08, eyeY, half.h * 0.19)
  face.fill({ color: palette.ink })
  face.circle(eyeX + half.h * 0.02, eyeY - half.h * 0.08, half.h * 0.07)
  face.fill({ color: lightenColor(palette.bubble, 0.85) })

  // Gill line — a soft curved contour just behind the eye/nose.
  const gillTone = darkenColor(palette.fishBody, 0.5)
  face.moveTo(half.w * 0.22, -half.h * 0.6)
  face.quadraticCurveTo(half.w * 0.3, 0, half.w * 0.2, half.h * 0.62)
  face.stroke({ color: gillTone, width: FISH_OUTLINE_WIDTH * 0.8, alpha: 0.4 })
}

/**
 * Small dual-stroke ✓ for the answered indicator (static visibility toggle only —
 * no animation; prefers-reduced-motion still shows it).
 */
function drawAnsweredCheckmark(checkmark: Graphics, palette: DeepSeaPalette): void {
  const s = ANSWERED_CHECKMARK_SIZE
  // Soft outer stroke, then crisp inner stroke (same path rebuilt each time).
  checkmark.moveTo(-s * 0.45, 0)
  checkmark.lineTo(-s * 0.1, s * 0.35)
  checkmark.lineTo(s * 0.45, -s * 0.4)
  checkmark.stroke({
    color: palette.accentCyan,
    width: ANSWERED_CHECKMARK_STROKE_WIDTH * 2.2,
    alpha: 0.3,
  })
  checkmark.moveTo(-s * 0.45, 0)
  checkmark.lineTo(-s * 0.1, s * 0.35)
  checkmark.lineTo(s * 0.45, -s * 0.4)
  checkmark.stroke({
    color: palette.accentCyan,
    width: ANSWERED_CHECKMARK_STROKE_WIDTH,
    alpha: 0.9,
  })
}

function buildFishSpriteFromTexture(texture: Texture, palette: DeepSeaPalette): FishEnsemble {
  const root = new Container()

  const aura = new Graphics()
  aura.label = "bioGlow"
  drawBioGlowAura(aura, palette)
  aura.visible = false
  root.addChild(aura)

  const sprite = new Sprite(texture)
  sprite.label = "fishSprite"
  sprite.anchor.set(0.5, 0.5)

  // Normalize sprite height to FISH_BODY_HEIGHT to match procedural fish size
  // (prevents oversized vendor sprites from dominating the scene).
  // Scale uniformly to preserve aspect ratio.
  if (texture.height > 0) {
    const scale = FISH_BODY_HEIGHT / texture.height
    sprite.scale.set(scale)
  }

  // Flip sprite horizontally to face right (race direction: left→right)
  sprite.scale.x *= -1

  root.addChild(sprite)

  // Tail-wag pivot near the nose (right edge). With the root rotating around
  // this point instead of the center, the sprite's tail end sweeps on
  // applyIdleSway even though no tail fin is drawn.
  root.pivot.x = FISH_SPRITE_TAIL_PIVOT_X

  const flankStripe = new Graphics()
  flankStripe.label = "fishFlankStripe"
  // NOTE: flankStripe left empty until syncFishTransform draws rank-dependent
  // fill (same logic as buildFishEnsemble, but sprite has replaced the body).
  root.addChild(flankStripe)

  const namePill = new Graphics()
  namePill.label = "fishNameLabelPill"
  root.addChild(namePill)

  const answeredCheckmark = new Graphics()
  answeredCheckmark.label = "fishAnsweredCheckmark"
  answeredCheckmark.position.set(ANSWERED_CHECKMARK_OFFSET_X, ANSWERED_CHECKMARK_OFFSET_Y)
  drawAnsweredCheckmark(answeredCheckmark, palette)
  answeredCheckmark.visible = false
  root.addChild(answeredCheckmark)

  const nameLabel = new Text({
    text: "",
    style: {
      fontFamily: FALLBACK_FONT,
      fontSize: 18,
      fontWeight: "600",
      fill: palette.accentCyan,
      align: "center",
    } satisfies TextStyleOptions,
  })
  nameLabel.label = "fishNameLabel"
  nameLabel.anchor.set(0.5, 1)
  nameLabel.position.set(0, FISH_LABEL_BASE_Y)
  root.addChild(nameLabel)

  return { root, aura, nameLabel, flankStripe, namePill, answeredCheckmark, sprite }
}

function buildFishEnsemble(palette: DeepSeaPalette): FishEnsemble {
  const root = new Container()

  const aura = new Graphics()
  aura.label = "bioGlow"
  drawBioGlowAura(aura, palette)
  aura.visible = false
  root.addChild(aura)

  const tail = new Graphics()
  tail.label = "fishTail"
  tail.position.set(-half.w, 0)
  drawTailFin(tail, palette)
  root.addChild(tail)

  const body = new Graphics()
  body.label = "fishBody"
  drawBody(body, palette)
  root.addChild(body)

  const backShade = new Graphics()
  backShade.label = "fishBackShade"
  drawBackShade(backShade, palette)
  root.addChild(backShade)

  const flankStripe = new Graphics()
  flankStripe.label = "fishFlankStripe"
  root.addChild(flankStripe)

  const belly = new Graphics()
  belly.label = "fishBelly"
  drawBelly(belly, palette)
  root.addChild(belly)

  const fins = new Graphics()
  fins.label = "fishFins"
  drawFins(fins, palette)
  root.addChild(fins)

  const face = new Graphics()
  face.label = "fishFace"
  drawFace(face, palette)
  root.addChild(face)

  const namePill = new Graphics()
  namePill.label = "fishNameLabelPill"
  root.addChild(namePill)

  const answeredCheckmark = new Graphics()
  answeredCheckmark.label = "fishAnsweredCheckmark"
  answeredCheckmark.position.set(ANSWERED_CHECKMARK_OFFSET_X, ANSWERED_CHECKMARK_OFFSET_Y)
  drawAnsweredCheckmark(answeredCheckmark, palette)
  answeredCheckmark.visible = false
  root.addChild(answeredCheckmark)

  const nameLabel = new Text({
    text: "",
    style: {
      fontFamily: FALLBACK_FONT,
      fontSize: 18,
      fontWeight: "600",
      fill: palette.accentCyan,
      align: "center",
    } satisfies TextStyleOptions,
  })
  nameLabel.label = "fishNameLabel"
  nameLabel.anchor.set(0.5, 1)
  nameLabel.position.set(0, FISH_LABEL_BASE_Y)
  root.addChild(nameLabel)

  return { root, aura, nameLabel, flankStripe, tail, namePill, answeredCheckmark }
}

export function setFishName(label: Text, name: string, onFont?: () => void): void {
  if (label.text === name) return
  label.text = name
  // Pixi caches metrics by font name, including those measured before Rubik loads.
  label.style.fontFamily = FALLBACK_FONT
  if (typeof document === "undefined" || !document.fonts) return
  document.fonts.load('600 18px "Rubik Variable"', name).then(
    () => {
      if (label.destroyed || label.text !== name) return
      label.style.fontFamily = FONT_FAMILY
      onFont?.()
    },
    () => { /* Keep the fallback when offline. */ },
  )
}

export interface FishSlot {
  playerId: string
  root: Container
  aura: Graphics
  nameLabel: Text
  /** Fixed logical Y (px) — never changes; lanes are stable by design. */
  laneY: number
  swayPhase: number
  reaction: FishReactionController
  lastProgress: number
  lastCorrect: boolean | undefined
  /** Snapshot: player has answered the current question (checkmark visibility). */
  lastAnswered: boolean | undefined
  lastStreakActive: boolean
  lastRank: number
  /** Display only: there is no room for this name. */
  nameCrowded?: boolean
}


/**
 * Berechnet die Basis-Y-Position für das Label basierend auf der Player-ID.
 * Ungerade Player-IDs erhalten gestaffelte Labels nach unten (Prinzip 4: Kollisionsvermeidung).
 * Prinzip 3: Alle magischen Zahlen als Konstanten.
 */
function computeLabelBaseY(playerId: string): number {
  // Nutze den laneSeed deterministische Hashing aus playerId
  const seedValue = laneSeed(playerId)
  // Ungerade Seeds: Label nach unten staffeln
  const staggered = (Math.floor(seedValue * 1000) % 2) === 1
  return staggered ? FISH_LABEL_BASE_Y + FISH_LABEL_STAGGER_OFFSET_Y : FISH_LABEL_BASE_Y
}

/** Builds a new fish slot at its assigned lane. */
export function createFishSlot(
  palette: DeepSeaPalette,
  reducedMotion: boolean,
  playerId: string,
  initialTargetX: number,
  laneY: number,
  fishTexture?: Texture,
  display = false,
): FishSlot {
  const swayPhase = ((laneSeed(playerId) % 1000) / 1000) * Math.PI * 2
  const ensemble = fishTexture && !reducedMotion ? buildFishSpriteFromTexture(fishTexture, palette) : buildFishEnsemble(palette)
  ensemble.root.label = `fish-${playerId}`

  const slot: FishSlot = {
    playerId,
    root: ensemble.root,
    aura: ensemble.aura,
    nameLabel: ensemble.nameLabel,
    laneY,
    swayPhase,
    reaction: new FishReactionController(reducedMotion, initialTargetX),
    lastProgress: 0,
    lastCorrect: undefined,
    lastAnswered: undefined,
    lastStreakActive: false,
    lastRank: 0,
  }

  // Per-fish tail wag phase — a dedicated SeededRandom stream reseeded from
  // the same deterministic playerId hash as the lane (never Math.random).
  const tailPhase = createSeededRandom(laneSeed(playerId)).range(0, Math.PI * 2)
  const body = new Container()
  for (const part of ensemble.root.children.slice()) {
    if (part === ensemble.namePill) break
    if (part !== ensemble.aura) body.addChild(part)
  }
  let nameReach: number | undefined
  if (display) {
    nameReach = Math.max(half.w + FISH_TAIL_LENGTH, (ensemble.sprite?.width ?? 0) / 2) + DISPLAY_NAME_GAP
    ensemble.nameLabel.style.fontSize = displayFontSize(TRENCH_LOGICAL_WIDTH, TRENCH_LOGICAL_HEIGHT)
    ensemble.nameLabel.anchor.set(0, 0.5)
    // Behind the tail: above the fish it would reach into the next lane.
    ensemble.answeredCheckmark.position.set(-nameReach, 0)
    sharpenText(ensemble.nameLabel)
  }
  // Over the aura (index 0), under the name pill.
  ensemble.root.addChildAt(body, 1)
  ensembleParts.set(slot, {
    body,
    flankStripe: ensemble.flankStripe,
    tail: ensemble.tail,
    namePill: ensemble.namePill,
    answeredCheckmark: ensemble.answeredCheckmark,
    tailPhase,
    nameReach,
    pillWidth: 0,
    lastStripeRank: -1,
    bodyColor: palette.fishBody,
    inkColor: palette.ink,
    isSprite: ensemble.sprite !== undefined,
    sprite: ensemble.sprite,
  })

  return slot
}

function showsFishName(slot: FishSlot): boolean {
  return !slot.nameCrowded && slot.lastRank > 0 &&
    (slot.lastProgress === 0 || slot.lastRank <= LABEL_VISIBILITY_RANK_THRESHOLD)
}

/** Canvas metrics where there are any (browser), else an estimate from the glyph count. */
function fishNamePillWidth(label: Text): number {
  let width = 0
  try {
    width = Math.round(label.width)
  } catch {
    // Node has no canvas.
  }
  return (width || label.text.length * label.style.fontSize * FISH_LABEL_CHAR_WIDTH) + FISH_LABEL_PILL_PAD_X * 2
}

/**
 * Display: gives every name its side and leaves out those without room. A name
 * goes ahead of its fish, or behind it where the screen ends or another name
 * is in the way. The better rank chooses first. Up to TOP_RANKS a name may also
 * stand behind the name in its way and touch a fish in the lane beside it.
 */
export function thinOutFishNames(slots: FishSlot[], leftEdge: number, rightEdge: number): void {
  type Box = { left: number; right: number; y: number }
  const crossing = (a: Box, b: Box) =>
    Math.abs(a.y - b.y) < DISPLAY_NAME_HEIGHT && a.left < b.right && b.left < a.right
  const entries = slots.flatMap((slot) => {
    const parts = ensembleParts.get(slot)
    if (parts?.nameReach === undefined) return []
    const { nameReach } = parts
    const x = slot.reaction.targetX()
    const halfFish = nameReach - DISPLAY_NAME_GAP
    const fish: Box = { left: x - halfFish, right: x + halfFish, y: slot.laneY }
    return [{ slot, parts, nameReach, x, fish }]
  }).sort((a, b) => a.slot.lastRank - b.slot.lastRank)
  const shown: Box[] = []
  for (const { slot, parts, nameReach, x, fish } of entries) {
    const top = slot.lastRank <= TOP_RANKS
    const width = fishNamePillWidth(slot.nameLabel)
    const behind = -nameReach - ANSWERED_CHECKMARK_SIZE - width
    const offsets = [nameReach, behind]
    if (top) {
      const inTheWay = shown.filter((other) => Math.abs(other.y - slot.laneY) < DISPLAY_NAME_HEIGHT)
      offsets.push(Math.min(behind, ...inTheWay.map((other) => other.left - x - DISPLAY_NAME_GAP - width)))
    }
    const nameAt = (offset: number): Box => ({ left: x + offset, right: x + offset + width, y: slot.laneY })
    const free = offsets.map(nameAt).filter((name) =>
      name.left >= leftEdge && name.right <= rightEdge && !shown.some((other) => crossing(name, other)))
    // Only a top name may cover a neighbouring fish, and only if every free place does.
    const place = free.find((name) =>
      !entries.some((other) => other.fish !== fish && crossing(name, other.fish))) ?? (top ? free[0] : undefined)
    const nameX = place && place.left - x
    slot.nameCrowded = nameX === undefined
    // A better rank is drawn on top, so no other fish hides its name.
    slot.root.zIndex = -slot.lastRank
    if (nameX !== undefined) {
      if (showsFishName(slot)) shown.push({ left: x + nameX, right: x + nameX + width, y: slot.laneY })
      parts.namePill.x = nameX
      slot.nameLabel.x = nameX + FISH_LABEL_PILL_PAD_X
    }
    syncFishTransform(slot)
  }
}

/** Applies the reaction controller's current eased state to the ensemble. */
export function syncFishTransform(slot: FishSlot): void {
  const parts = ensembleParts.get(slot)
  // Sprite fish rotate around a nose pivot (root.pivot.x); compensate the
  // position so the pivot rides the target x and the body stays centered.
  const pivotX = parts?.isSprite ? FISH_SPRITE_TAIL_PIVOT_X : 0
  slot.root.position.set(
    slot.reaction.glideX() + slot.reaction.shakeOffsetX() + pivotX,
    slot.laneY + slot.reaction.hopOffsetY() + slot.reaction.sinkOffsetY(),
  )
  const bumpOffset = slot.reaction.bumpOffset()
  const labelBaseY = computeLabelBaseY(slot.playerId)
  const beside = parts?.nameReach !== undefined
  // Beside the fish the name stays in its lane while the fish hops or sinks.
  slot.nameLabel.position.y = beside ? slot.laneY - slot.root.y : labelBaseY - bumpOffset
  const auraScale = slot.reaction.auraPulseScale()
  slot.aura.scale.set(auraScale, auraScale)

  if (!parts) return

  if (parts.lastStripeRank !== slot.lastRank) {
    parts.flankStripe.clear()
    drawFlankStripe(parts.flankStripe, parts.bodyColor, slot.lastRank)
    parts.lastStripeRank = slot.lastRank
  }

  // Label-Sichtbarkeit nach Ranking: Top-N zeigen Namen, dahinter Ruhe.
  // Verhindert Überlappungen bei hoher Dichte und keine Flackerei (Ranking stabil).
  // Prinzip 3: Schwelle ist Konstante.
  const shouldShowLabel = showsFishName(slot)

  parts.answeredCheckmark.visible = slot.lastAnswered === true
  parts.namePill.y = beside ? slot.nameLabel.position.y : -bumpOffset
  const labelKey = shouldShowLabel ? slot.nameLabel.style.styleKey + slot.nameLabel.text : ""
  if (parts.labelKey === labelKey) return
  parts.labelKey = labelKey
  // Dynamische Pill-Breite aus Textmetriken, begrenzt durch Prinzip 4 (safe-zones)
  let pillWidth = FISH_LABEL_PILL_MIN_WIDTH
  if (shouldShowLabel && slot.nameLabel.text) {
    pillWidth = fishNamePillWidth(slot.nameLabel)
    if (!beside) pillWidth = Math.min(FISH_LABEL_MAX_PILL_WIDTH, pillWidth)
  }
  parts.pillWidth = pillWidth
  // Der Text muss mit der Pill verschwinden. Nur die Fläche zu unterdrücken
  // liess die Namen weiterhin stehen — bloss ohne Hintergrund, also schlechter
  // lesbar als vorher statt ruhiger.
  slot.nameLabel.visible = shouldShowLabel

  const pillHeight = beside ? DISPLAY_NAME_HEIGHT : 18 + FISH_LABEL_PILL_PAD_Y * 2
  parts.namePill.clear()
  if (shouldShowLabel) {
    parts.namePill.roundRect(
      beside ? 0 : -pillWidth / 2,
      beside ? -pillHeight / 2 : labelBaseY - pillHeight + 4,
      pillWidth,
      pillHeight,
      pillHeight / 2,
    )
    // Beside the fish the name can stand on bright coral.
    parts.namePill.fill({ color: parts.inkColor, alpha: beside ? 0.75 : 0.42 })
  }

  // Answered checkmark — static visibility only (no motion / reducedMotion path).
}

/**
 * Subtle idle sway (body rotation) + tail wedel-sway. Never touches the
 * lane/glide position — only local rotation on the body root + tail pivot.
 */
export function applyIdleSway(
  slot: FishSlot,
  globalTimeSec: number,
  reducedMotion: boolean,
): void {
  const parts = ensembleParts.get(slot)
  if (!parts) return

  parts.body.rotation = reducedMotion
    ? 0
    : Math.sin((globalTimeSec + slot.swayPhase) * FISH_SWAY_SPEED) *
      FISH_SWAY_AMPLITUDE
  if (parts.tail) {
    parts.tail.rotation = reducedMotion
      ? 0
      : Math.sin((globalTimeSec + parts.tailPhase) * FISH_TAIL_WAG_SPEED) *
        FISH_TAIL_WAG_AMPLITUDE
  }
}
