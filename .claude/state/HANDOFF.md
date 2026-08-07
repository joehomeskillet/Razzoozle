---
project: source
written: 2026-08-07
reason: "Übergabe nach Session 4415e778 (Tiefsee-Fischrennen fertiggestellt, Maya-Flut abgeschlossen, visuelle Politur-Welle + Asset-Integration beider Szenen, Blüten-Battle-Fauna-Polish). Offen: Kulissen-Verdrahtung der Asset-Pyramide, Hasen-Optik, Design-Direktoren-Synthese."
---

# Handoff — Razzoozle (Stand 2026-08-07, main = 2ee238d14)

## Rolle und Arbeitsweise (Owner-Direktiven, bindend)

- **Fable orchestriert, codet nicht selbst.** Workflows + Mikro-WPs + Code-Vorabklärung.
  Ausnahme: Merge-Konflikte, Contract-Autorschaft, Architektur.
- **Lanes:** grok-build und minimax-code sind ab 2026-08-06 **feste Worker-Lanes in jeder
  Welle** (Owner-Direktive „brauche bitte grok und minimax als worker … zukünftig",
  Memory `feedback_lane_preference_grok_minimax`). Daneben: agy, codex, cursor,
  orca (kimi-k3 / deepseek-v4-flash+pro), sonnet-worker.
- **Orca-Free-Quota läuft am 28.08.2026 ab** — Owner will sie aufgebraucht sehen
  (deepseek-v4-flash-free, deepseek-v4-pro-free). Restkontingent regelmäßig prüfen.
- **Worker-Lanes planen nie** (Memory `feedback_no_planning_by_worker_lanes`) — Planung
  durch GPT-/Opus-/Fable-Subagenten.
- Beweisbild-Pflicht mit Nach-Crop · `claude-wp-verify` vor Merge · `git status` ist das
  einzige Erfolgskriterium für Lane-Läufe · nie `pkill` · `CI=true` ist kein
  Guard-Override · Worktree-Cleanup nur in agentenfreien Fenstern.
- **Dev-Server nach jedem Beweisbild beenden** — in dieser Session liefen sechs
  Vite-Instanzen stundenlang verwaist (Owner-Rüge). Ports mit
  `ss -lptn "sport = :<port>"` ermitteln und gezielt beenden.

## Was auf main fertig ist

**Tiefsee-Fischrennen (Modell B pur):** komplett — `experience_core`/`_core`-Modularisierung,
Rust-Payload (`deep_sea_display.rs`, Emit über `status_emit.rs:288`, Wire-Tag `deepSea`),
TrenchScene mit 9-Label-Contract, Fisch-Slots, Lanes, e2e-Helper. Politur: weicher
Wasserverlauf, Licht-Shafts, Fels-Bezier, Meeresboden-Deko, Kelp/Korallen; Fische als
Tropfenkörper mit Flossen/Auge/Kiemen/Rang-Streifen/Label-Pill.
Asset-Pipeline: Registry + Loader (`fish`/`sharks`/`flora`/`terrain`/`decor`), Attach-
Verdrahtung mit `assets`/`loadAssets`, `sharkView.ts` (Patrouille + Angriffszug).

**Maya-Pyramide:** Flut von 53 WPs abgeschlossen (Issues #1223–#1275 geschlossen).
Politur: Steinfugen, Verwitterung, Moos, Mitteltreppe, Gold-Glanz, Jungle-Baumreihen,
Boden-Streuung, Himmel-Verlauf, Wolkenbänke, Sonnen-Halos. Verdrahtung: Attach lädt
Assets fehler-tolerant, Scene reicht durch, `climberSlots` rendert über `ClimberView`,
Atmosphären-Controller gemountet, Figuren-Mapping, Jungle-Sprite-Hydration, Registry um
13 Vendor-Motive erweitert.

**Blüten-Battle-Fauna-Polish:** drei Hasen dauerhaft sichtbar, hüpfend, vor dem Zaun
(Wetter-Layer, Y-Band aus `FENCE_BOTTOM_Y_RATIO`); Eier-Spawnen per
`EGGS_ENABLED = false` + Instanz-Flag `enableEggs` abgeschaltet, Mechanik vollständig
erhalten. Schmetterlinge: **gestrichen** — es gab nie eine Implementierung, nur tote
Konstanten (Owner: „ignorieren").

**Assets:** 56 Vecteezy-Motive auf main. Pyramide 13 PNGs (jungle/stone/clouds/fauna,
1,7 MB), Tiefsee 43 Motive (fish/coral/kelp/rock/decor, 6,5 MB), je mit `frame-map.md`,
LICENSE-SOURCES und sha256-Manifest. Dazu `vendor/structure/pyramid-scene-bg.png`
(1920×1080, aus der lizenzierten Chichén-Itzá-SVG abgeleitet) mit ausgemessenen
Koordinaten in `vendor/structure/frame-map.md`.

Gates zuletzt grün: vitest 2338 passed, types Done, tokens:validate 0 Issues. Gepusht.

## Was offen ist (Priorität von oben)

1. **Kulisse verdrahten (WP pybg-2, läuft bei sonnet-worker).** Die Asset-Pyramide ist
   erzeugt, wird aber von der Szene nicht benutzt — die Szene malt weiter ihre eigene.
   Owner-Frage dazu wörtlich: „wo ist die pyramide aus den assets?". Auftrag: Alias +
   Loader-Feld (`sceneBackdrop`), Sprite formatfüllend im hintersten Layer, prozedurale
   Painter für Himmel/Sonne/Jungle/Pyramide dann NICHT zusätzlich zeichnen, Kletterer über
   `stepMath` auf die 8 gemessenen Stufenkanten setzen (35.0 / 39.4 / 44.0 / 48.8 / 54.4 /
   60.8 / 68.1 / 74.3 % Höhe; X-Mitte 51.2 %; Basis 75.7 %). **Achtung Raster-Budget:**
   `_core/svg-bake/configs.ts` skaliert unbekannte Aliase auf 512 px — genau daran sind die
   Kletterer-Sprites zerbrochen; für den Hintergrund einen eigenen Eintrag setzen.
2. **Hasen-Optik (WP flb-hase2, Neustart nötig).** Owner: „hasen sehen scheisse aus. bitte
   mehr an den vögel orientieren, diese sind perfekt." Verhalten stimmt bereits; nur
   `GardenRabbitTextures.ts` überarbeiten: kompakte lesbare Silhouette, kräftige Farbe mit
   hellem Bauch, sichtbares Auge, sauberer Umriss, zwei klare Zustände wie der
   Vogel-Flügelschlag, größer als bisher. Referenzbild:
   `docs/handoff/` bzw. Crop der Vögel aus der Garden-Preview.
3. **Design-Direktoren-Synthese.** Owner: „alle designdirektoren, sie sollen sich
   gegenseitig hochpushen." Drei Spezifikationen liegen unter `docs/handoff/`
   (agy, grok, minimax). Fable und Kimi K3 starben am Watchdog — neu ansetzen oder mit
   dreien weitermachen. Danach Cross-Review-Runde (jeder kritisiert die anderen), daraus
   eine verbindliche Spec bauen und umsetzen lassen.
   **Konsens der drei:** Vegetation von ~35 auf 20–25 Motive reduzieren, Größen
   vereinheitlichen (springen aktuell 30–200 px), Bildmitte der Pyramide vorbehalten,
   Kletterer mit erkennbaren Gliedmaßen + Sockel/Schatten, Himmel-Artefakte weg.
   **Achtung:** Alle drei schlagen harte Hex-Farben vor (#E63946, #457B9D, #FF6B6B) —
   das verstößt gegen die Token-Regel und würde `tokens:validate` brechen. In der Synthese
   auf Palette-Token umschreiben.
4. **Nahtkanten im Hintergrundbild.** Bei ~11 % und ~89 % der Breite laufen sichtbare
   senkrechte Kanten durchs Bild (Verbreiterung durch Ansetzen von Randstreifen).
   Besserer Weg: SVG mit Breite 1920 rendern (ergibt 1920×1920) und den passenden
   1080-Streifen herausschneiden — keine Nähte, Pyramide unverzerrt. Danach die
   frame-map-Werte neu erheben.
5. **Deep-Sea-Restarbeiten:** Sprite-Hydration in `trenchLayers.ts` und `fishSlot.ts`
   (Loader liefert bereits alle Gruppen), `sharkView` in `TrenchScene` einhängen
   (Andockpunkt: `TrenchScene.ts` Reaktions-Edge bei `lastCorrect === false`),
   Presenter-HUD, Player-Mini fürs Handy, e2e-Helper + Spec.
6. **Backlog-Issues:** #1276 (Politur-Sammlung: laneX-Clamp, Label-Überlappungen bei 30
   Fischen, Fisch-Sheet-Split, sqrt-Konstante, e2e-Helper-Extraktion, Pill-Breite aus
   Textmetriken), #1277 (Eigenteam-Auflösung für PyramidPlayerStatus, Rust-seitig).

## Fallstricke aus dieser Session

- **Session-API-Fehler reißen alle Subagenten gleichzeitig mit.** Zweimal passiert: vier
  bzw. vier Agenten starben zeitgleich am Watchdog, ohne Commit. In-harness-Lanes
  (`sonnet-worker` mit `isolation: worktree`) überleben zuverlässiger als externe
  CLI-Lanes. Nach solchen Ausfällen immer erst `git log main..<branch>` prüfen — meist
  ist nichts zu retten, aber auch nichts kaputt.
- **Worker leaken in den Haupt-Tree.** Ein WP schrieb Änderungen uncommitted nach
  `/nvmetank1/projects/Razzoozle/source` statt in seinen Worktree. `git status` im
  Haupt-Tree nach jedem Report prüfen.
- **Parallel gebaute Pakete passen nicht zusammen.** Registry, Loader und Renderer waren
  einzeln grün getestet — aber der Loader legte Texturen in eine Gruppe, während der
  Renderer benannte Felder erwartete. Sprites wären nie erschienen. Nach jeder
  Asset-Welle die ganze Kette per grep durchgehen: Registry → Loader → Layer → Sprite.
- **Frame-Koordinaten und Raster-Budget müssen zusammenpassen.** Die Figuren-Frames sind
  für 768 px definiert, das Budget skalierte auf 512 — Ergebnis waren unkenntliche
  Farbklötze.
- **Merge-Konflikte durch veraltete Basis.** Mehrere Fix-Worker bauten gegen
  `origin/main` statt gegen den lokalen `main` und lieferten Änderungen, die bereits
  gemergt waren. Im Dispatch-Prompt immer explizit sagen, gegen welche Basis zu arbeiten
  ist.
- **rtk kürzt auch Redirect-Ausgaben.** Review-Diffs immer mit
  `rtk proxy bash -c '{ … } > datei'` bauen und mit `grep -c truncated` prüfen.

## Referenzen

- Design (bindend): `docs/design/tiefsee-fischrennen-design.md`, `docs/design/pyramid-maya-design.md`
- Politur-Vorgaben: `docs/design/visual-polish-wps.md` (enthält die Asset-Direktive)
- Verdrahtungs-Contract: `docs/design/pyramid-wiring-contract.md`
- Design-Direktoren-Specs: `docs/handoff/pyramid-polish-spec-{agy,grok,minimax}.md`
- WP-Manifest der Maya-Flut: `docs/design/pyramid-wps/flood-manifest.md`
