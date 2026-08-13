# Asset Sources — Pyramiden-Aufstieg (CC0)

**Zweck:** Lückenlose Quell-/Lizenznachweis-Liste für alle im Modus „Pyramiden-Aufstieg" verwendeten
CC0-Fremdassets, gemäß ADR-013 v2 §„Assetentscheidung" (verbindlich: „`SOURCES.md` mit Quelle,
Lizenz, Änderungen und Importdatum") und SDD §9.1. Zentrale Figuren, Pyramide und Summit sind
Eigenproduktion und stehen **nicht** hier — nur Ambient-Elemente, Partikel, Lichtmasken und
Blockout-/Produktionsobjekte.

Primärquelle: [Kenney](https://kenney.nl) — jede Assetseite weist CC0 aus, keine Attribution
erforderlich (siehe [Kenney License FAQ](https://kenney.nl/support)). Assets werden lokal
übernommen, nie remote gehotlinkt.

---

## Kenney-Packs

| Pack | Lizenz | Quelle | Verwendungszweck (Pyramiden-Aufstieg) | Status |
|---|---|---|---|---|
| Particle Pack | CC0 | https://kenney.nl/assets/particle-pack | Staub bei Landung/Sprung, Sterne/Funken bei Overtake, Landeeffekte, Summit-Partikel (SDD §9.1, `EffectsLayer`) | referenziert (WP-04 importiert) |
| Light Masks | CC0 | https://kenney.nl/assets/light-masks | Fackellicht (Tempel-Hintergrund), Summit-Glow, Stufen-Highlight beim Zielstufen-Leuchten (SDD §9.1, §11 „Zielstufe leuchtet") | referenziert (WP-04 importiert) |
| Sketch Desert | CC0 | https://kenney.nl/assets/sketch-desert | Frühe Tempel-/Wüstenkomposition und ausgewählte Nebenelemente für `TempleBackLayer` (Säulen, Silhouetten) — nur Blockout/Nebenobjekte, keine zentrale Pyramidengrafik (SDD §9.1) | referenziert (WP-04 importiert) |
| Background Elements | CC0 | https://kenney.nl/assets/background-elements | Himmel, Berge, Wolken, entfernte Silhouetten für `BackgroundLayer` (SDD §9.1, analog `layer-sky`/`layer-distant-hills` aus flower-battle) | referenziert (WP-04 importiert) |

**Status-Legende:**
- `referenziert` — Assetseite geprüft, Verwendungszweck festgelegt, Dateien noch nicht importiert.
- `importiert` — Dateien liegen lokal unter `assets/pyramid-climb/`, Importdatum unten ergänzt.

---

## Import-Protokoll (bei jedem tatsächlichen Dateiimport zu ergänzen)

Sobald WP-04 (Assetimport CC0) konkrete Dateien übernimmt, ist pro Datei ein Eintrag nach diesem
Schema anzuhängen (Vorbild: `docs/design/flower-battle-asset-inventory.md`):

| Feld | Wert |
|---|---|
| Quelle | (exakte Kenney-Assetseite) |
| Lizenz | CC0 |
| Importdatum | (Datum) |
| Production Path | `assets/pyramid-climb/<layer>/<datei>` |
| Änderungen | (z. B. Recolor, Zuschnitt, Atlas-Packung) |
| Scene Layer | (`background` / `temple` / `pyramid` / `effects` / `foreground`) |

---

## Ausschlüsse

- Keine Kahoot-Grafiken.
- Keine generierten Mockups oder KI-/Laufzeit-Bildgenerierung für Kern-Assets.
- Fremde Markenassets werden nicht übernommen.
- PixiJS Open Games (Code-Referenz, siehe ADR-013 §„Beispielcode") liefert **keine** Grafik- oder
  Figma-Assets für diesen Modus — nur Code-Muster (Screen-Lifecycle, Asset-Bundles).

---

## Quellen

- ADR-013 v2: `docs/adr/013-pixi-spine-hybrid-presenter.md`
- SDD: `docs/design/pyramid-climb-pixi-motion-sdd.md`
- Kenney License FAQ: https://kenney.nl/support
