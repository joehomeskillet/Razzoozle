# Heuschreckenschwarm — eingefrorener Vertrag

Status: accepted, 2026-08-04.

## Entscheidungen des Auftraggebers

- Die Schmetterlinge werden ersetzt. **Im Normalzustand gibt es gar keine
  Insekten mehr** — keine ruhigen Einzeltiere, kein Grundrauschen.
  Heuschrecken erscheinen ausschliesslich, wenn der Debuff wirkt.
- Der Debuff **blockiert das Wachstum für eine Runde**. Kein Rückschritt auf
  eine niedrigere Stufe: richtige Antworten bringen dem betroffenen Team eine
  Runde lang schlicht kein Wachstum. Mechanisch das Gegenstück zum
  Regenschirm.
- Der Schwarm ist ein Warnsignal. Er muss auf dem Presenter aus Entfernung
  sofort als Angriff lesbar sein, nicht als Dekoration.

## Teil A — Server

Neuer Powerup-Typ neben `AcidRain`, `Fertilizer`, `Sunbeam`, `Umbrella`
(`rust/protocol/src/experience.rs`). Gleiche Form wie `AcidRain`: er zielt auf
ein fremdes Team und läuft nach einer Frage ab.

Wirkung in der Wachstumsanwendung
(`rust/server/src/socket/lifecycle/flower_battle_tick.rs`,
`apply_question_growth` / `ratio_to_base_growth`): solange der Effekt aktiv
ist, ergibt der Wachstumsbeitrag des betroffenen Teams für diese Frage
**null**. Die Antworten selbst zählen normal für Punkte und Rangliste — nur
das Pflanzenwachstum ruht. Die Wachstumsstufe sinkt nie.

Der Regenschirm schützt dagegen, genau wie gegen sauren Regen. Prüfe, wie
`Umbrella` das heute tut, und häng dich an dieselbe Stelle — kein zweiter
Schutzmechanismus.

Serialisierter Name: `locust_swarm`. Der Effekt muss im Display-Snapshot
ankommen, damit der Client ihn zeichnen kann; nutze denselben Weg wie
`acid_rain`, keinen neuen.

## Teil B — Schwarm-Renderer

Neue Datei
`packages/web/src/experiences/flower-battle/rendering/atmosphere/GardenLocustController.ts`.
Vorbild und Bauplan: `GardenEggController.ts` (gepoolt, prozedural gebackene
Formen, `spawn`/`update`/`destroy`, Konstanten ausgelagert). Kein neues
Muster erfinden.

```ts
export interface GardenLocustControllerOptions {
  container: Container
  /** Körperfarbe, vom Aufrufer aus den Theme-Tokens aufgelöst. */
  bodyTint: number
  /** Flügelfarbe, ebenfalls vom Aufrufer. */
  wingTint: number
  reducedMotion?: boolean
  seed?: number
}

export class GardenLocustController {
  constructor(options: GardenLocustControllerOptions)
  /**
   * Schwarm über das Beet an (x, y) einfliegen lassen.
   * `intensity` 0..1 skaliert Anzahl und Dichte.
   */
  attack(x: number, y: number, intensity?: number): void
  /** Schwarm über dem Beet an (x, y) abziehen lassen. */
  release(x: number, y: number): void
  update(dtMs: number): void
  destroy(): void
}
```

Verhalten: der Schwarm fliegt von einer Bildschirmkante herein, sammelt sich
über dem Zielbeet und kreist dort in unruhigen, nicht synchronen Bahnen.
Einzeltiere haben unterschiedliche Geschwindigkeit und Phase — ein Schwarm,
der im Gleichtakt fliegt, liest sich als Fehler. Beim Abziehen löst sich die
Wolke auf und verlässt das Bild.

Feste Pool-Grösse als Konstante, kein Alloc pro Angriff. Gesäter Zufall über
`atmosphere/seededRandom.ts`. Kein `Math.random()`, kein `Date.now()`.
Formen prozedural gebacken wie beim Ei-Controller, keine neuen Assets.
Farben ausschliesslich über die Optionen — kein Hex im Controller.

`reducedMotion: true`: der Schwarm ist trotzdem **sichtbar** — er ist eine
Spielinformation, keine Zierde — aber statisch positioniert statt kreisend,
und ohne Einflug-Animation.

**Wichtig zur Testumgebung:** Wenn du Texturen über ein Canvas backst, prüfe
`typeof canvas.getContext === "function"`, nicht nur ob `document` existiert.
In der Node-Testumgebung existiert `document`, aber das Canvas hat keine
Zeichenfläche. Genau daran ist der Puff-Controller gescheitert.

Datei unter 400 Zeilen.

## Nicht Teil dieses Vertrags

Das Entfernen der Schmetterlinge und die Verdrahtung in `GardenScene.ts`
kommen später — dort arbeitet gerade die Renderschicht der Pflanze. Ebenso
die Abstimmungs-UI für den neuen Powerup.
