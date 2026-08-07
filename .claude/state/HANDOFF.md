---
project: source
written: 2026-08-07
reason: "Übergabe nach Session f34706b0 (Design-Direktoren-Synthese, Pyramiden-Restfehler behoben, Backdrop nahtfrei neu gerendert, Hasen als Pixel-Sprites, Kletterer gezeichnet). Offen: Tiefsee-Sprite-Politur, Issues #1276/#1277."
---

# Handoff — Razzoozle (Stand 2026-08-07 mittags, main = 7d54b9aed, gepusht)

## Rolle und Arbeitsweise (Owner-Direktiven, bindend)

- **Fable orchestriert, codet nicht selbst.** Ausnahmen: Merge-Konflikte, Contract-Autorschaft,
  Architektur — und was der Owner ausdrücklich Fable zuweist (in dieser Session: die Hasen).
- **Lanes:** grok-build und minimax-code sind feste Worker-Lanes in jeder Welle. Daneben:
  agy, codex, cursor, orca (Free-Quota **läuft 28.08. ab**, soll aufgebraucht werden),
  sonnet-worker. Worker-Lanes planen nie.
- Beweisbild-Pflicht mit Nach-Crop · `claude-wp-verify` vor Merge · `git status` ist das
  einzige Erfolgskriterium · nie `pkill` · `CI=true` ist kein Guard-Override ·
  **Dev-Server nach jedem Beweisbild beenden** (Port via `ss -lptn "sport = :<port>"`).

## Was in dieser Session auf main kam

**Design-Direktoren-Synthese** (`docs/design/pyramid-polish-spec.md`, bindend). Cross-Review
der drei Entwürfe durch grok, minimax und Qwen. Der entscheidende Befund kam aus der eigenen
Bildanalyse: seit `af212113c` liefert der Backdrop Himmel, Wolken, Dschungel, Wiese und die
komplette Pyramide. Die Streitfrage der drei Entwürfe („25 oder 17 oder 42 Vegetationsmotive")
war damit gegenstandslos — **das richtige Budget ist 0**, die Layer werden abgeschaltet statt
umsortiert. Alle Hex-Vorschläge verworfen; `pyramidPalette.ts` hat 14 semantische Kanäle.

**Pyramide vollständig.** Alle fünf gemeldeten Restfehler plus ein sechster (drei blassgrüne
Geister-Ovale) sind weg: ungeschnittenes Glyph-Sheet, doppelte Wiese, blasse Ränder,
Nahtkanten, Streuvegetation. Backdrop nahtfrei aus der Quell-SVG neu gerendert
(`rsvg-convert -w 1920 -h 1920`, Crop y=700..1780) mit **Generator-Skript**
`scripts/build-pyramid-backdrop.sh` — vorher existierte keines, die Erzeugung stand nur als
Prosa in `LICENSE-SOURCES.md`. `frame-map.md` neu vermessen: Symmetrieachse 51,2 %, Basis
82,2 %, Tempelplattform 25,5 %, Dach 11,0 %, **sieben** Stufenkanten statt acht.
`stepMath.ts` nachgezogen.

**Kletterer gezeichnet statt Vendor-Sprite.** Drei Anläufe: erst Weiss-Keying, dann die echte
Maskenhälfte des Sheets (`figur_climber_pose.right` bzw. `figur_chief_dancer.dark` — die
Prosa in der frame-map, die von „zwei Tänzerposen" spricht, ist falsch). Beides scheiterte am
Motiv selbst: eine Maya-Zeremonienfigur mit Ornamentlinien, gezeichnet für 768 px, ist bei
44 px nicht darstellbar. Jetzt sechs geschlossene Vektorformen mit Ink-Kontur, 313 Zeilen
Sprite-Pipeline entfernt. Sockel sitzt unter den Füssen.

**Hasen als Pixel-Sprites** (`GardenRabbitTextures.ts`, von Fable gezeichnet, zwei Anläufe).
Der erste Versuch war eine Polygon-Silhouette — zu weich und zu detailliert. Der Owner will
Klötzchen im Stil der Vögel. Jetzt ein 30×24-Zellenraster aus ganzzahligen Rechtecken,
nearest-neighbour hochskaliert. Aus dem Vogel-PNG gemessen und übernommen: zwei flache
Körperblöcke mit harter Naht, **keine Kontur**, reinschwarze Augen, ein gesättigter Akzent
unter 2 % der Fläche, 13 Formen. Körper 46 logische px (Vögel: 36–54).
**Mount auf `layer-fence`** — der einzige Layer, der beide Owner-Regeln erfüllt: vor dem Zaun,
hinter den Pflanzen. `layer-weather` erfüllte nur die erste.

**Tiefsee-Sprites ebenfalls auf main.** Die Kette ist verdrahtet und im Bild belegt:
`void assets` weg, Adapter alias-sortiert, Fisch pro `playerId` deterministisch, sharkView
eingehängt, beide Empfänger erzeugen echte Sprites. Drei Durchgänge waren nötig — Fischgrösse
auf Bahnhöhe normiert, prozedurale Schwanzflosse entfernt (sie wurde zusätzlich zum Sprite
gezeichnet, dasselbe Doppelungsmuster wie der Pyramiden-Vordergrund), Sheet-Aliase
ausgemustert. **Wichtig für die nächste Runde:** der Worker hatte dabei acht saubere Fische
zu Unrecht mitgelöscht; eine eigene Alpha-Messung aller vierzehn Vendor-PNGs plus
Kontaktbogen zeigte, dass alle freigestellt sind. Defekt war genau ein Alias (`fish_01`, eine
SVG mit neun Clownfisch-Mimiken auf Vollfläche). Der türkise Kreis hinter einzelnen Fischen
ist **kein** Asset-Fehler, sondern die Streak-Aura (`bioGlow`, `fishSlot.ts:373-375`,
sichtbar ab `streak >= 3`).

## Qualitäts-Offensive (Owner: „bis Triple-AAA-Indie-Niveau, visuell wie Spielmechanik")

**Referenz ist Blüten-Battle** (Owner-Direktive). Verbindliche Direktion:
`docs/design/scene-quality-direction.md` — dort stehen die Zahlen, die elf
Prinzipien der Referenz, die Dramaturgie-Anforderungen und sieben belegte Fehler.

**Der Abstand in Zahlen:** Atmosphärensystem 5 635 Zeilen (Blüten-Battle) gegen
470 (Pyramide, Faktor 1:12) und 101 (Tiefsee, 1:56). Bewegte Bildfläche der
Tiefsee bei sechs Spielern: 0,7 %.

**Der zentrale Befund: die Maschinerie liegt bereits im Repo und wird nicht
benutzt.** Partikel-Engine mit elf Presets (`shared/effects/`),
Celebration-Service, Ton-/Haptik-Service — alle nur an Blüten-Battle
angeschlossen. Die Pyramide hat sogar einen leeren `layer-particles` mit dem
Kommentar „PyramidScene mounts effects here". **Regel: erst anschliessen, dann
bauen.**

Die Pyramide braucht keine neue Architektur (Aggregator-Muster ist richtig,
nutzt sogar `_core/atmosphere`), sondern Dichte: Bewohner, Streudetails, 4 statt
~140 Konstanten. Die Tiefsee hat gar kein System.

**Keine Dramaturgie:** Rundenstart, Zieleinlauf und Spielende lösen in beiden
Szenen nichts aus; `phase` wird bis zur Szene durchgereicht und dort ignoriert.
Die Pyramide teleportiert die Figur auf die neue Stufe (die Tiefsee gleitet seit
Langem korrekt). Kein Modus hat eine Siegesfeier — die Szene friert ein, und das
generische Podium wird auf dem Display gar nicht gezeigt.

**Mechanik:** Blüten-Battle hat echte Entscheidungen (Power-up- und
Zielteam-Wahl). Pyramide und Tiefsee haben keine. Ungenutzt auf der Leitung:
`DeepSeaPlayerState.answered`/`score`, `PyramidTeamState.lastRatio`, `streak`
(wirkt bei der Pyramide bis Faktor 1,5 auf die Punkte, wird nie angezeigt),
`winnerTeamIds` (emittiert, nie dargestellt). **Halb gebaut:**
`player:selectConfidence` existiert im Protokoll, Server ist ein Logging-Stub,
Client sendet nie — ein Risiko-Ertrag-Einsatz war geplant.
**Offene Owner-Entscheidung:** kein Modus hat eine Aufholmechanik; ein Vorsprung
ist uneinholbar (Direktion §7.3).

### Erledigt (auf main)
Kelp erscheint (Contract-Fehler: alphabetische Sortierung traf gemischte
`flora`-Gruppe) · zwei Hai-Kontaktbögen raus, zwölf Motive behalten · HUD zeigt
Timer und Antwortzähler · Sprite-Fische haben Schwanzbewegung · `reducedMotion`
und `quality` erreichen die Pyramiden-Szene, abgestuft statt eingefroren ·
`areClimbersSettled` prüft wirklich · Führungsmarker ab dem ersten Snapshot.

## Was offen ist

1. **Deep-Sea-Rest:** Presenter-HUD, Player-Mini fürs Handy, e2e-Helper + Spec. Vorbilder
   stehen in `docs/design/deep-sea-sprite-hydration-contract.md` §C/§D.
2. **Issues #1276** (Politur-Sammlung: laneX-Clamp, Label-Überlappungen bei 30 Fischen,
   Fisch-Sheet-Split, e2e-Helper-Extraktion) und **#1277** (Eigenteam-Auflösung für
   PyramidPlayerStatus, Rust-seitig). Für #1277 ist Option (a) die kleinere: `teamId` additiv
   auf `SUCCESS_RECONNECT.player`, dem FLB-Präzedenzfall folgend (`experience.rs:545`).
   Der Fisch-Sheet-Split aus #1276 hat jetzt einen konkreten Kandidaten: `vendor/fish/fish-01.svg`
   ist regelmässig 3×3 à 500 px aufgeteilt und liesse sich sauber clippen.
3. ~~Zwei gerettete Commits~~ — **erledigt, beide obsolet.** Sie liegen weiterhin als
   `refs/rescued/*` im Repo, sind aber nachgeprüft gegenstandslos: die
   `flowerBattle.reveal.*.title`-Keys, die `wt-2081520` löschen wollte, existieren im main
   nicht mehr (alle sechs Locales sind bereits deckungsgleich ohne sie), und
   `feat/flb-skeleton-swap` ist längst gemergt (`f12d34ac2`) — der gerettete Branch liegt
   542 Dateien hinter main. Die Refs können gelöscht werden, kosten aber nichts.

## Fallstricke aus dieser Session

- **Der GitNexus-Block in AGENTS.md sabotiert die Worktree-Pflicht.** Er schreibt
  `gitnexus_impact` vor jedem Symbol-Edit vor, aber der MCP-Server kann Repos unter
  Worktree-Pfaden nicht auflösen. MiniMax ist zweimal daran gescheitert. Seither steht in
  jedem Dispatch-Prompt ein ausdrückliches GitNexus-Verbot. Wenn der Block bleiben soll,
  gehören die MUST-Regeln auf „im Haupt-Checkout" eingeschränkt.
- **`claude-wp-verify` meldet durchgehend `rogue-merge-detected`** — Fehlalarm. Die gemeldete
  Commit-Liste ist bei allen Branches identisch und entspricht dem Vorsprung des lokalen
  `main` gegenüber `origin/main`. Die drei Kernpunkte (echte Commits, erwartete Dateien, kein
  Leak) deshalb manuell prüfen.
- **Push geht nach `origin` (Gitea), nicht nach `github`.** GitHub ist ein Mirror mit eigenem
  Commit und liegt 656 Commits zurück; ein Push dorthin wird abgelehnt.
- **Worker leaken weiter in den Haupt-Tree.** Ein gescheiterter Lauf liess `ClimberView.ts`
  uncommitted plus eine `.backup`-Datei liegen. Nach jedem Report `git status` prüfen.
- **Stille Doppelbedeutungen fallen erst auf, wenn eine Liste gefüllt wird.**
  `missingAliases` im Deep-Sea-Loader hiess mal „alle fehlenden", mal „die fehlenden
  Pflichtaliase" — unsichtbar, solange `DEEP_SEA_SCENE_REQUIRED_ALIASES` leer war.
- **Vendor-Sheets enthalten oft zwei Varianten** (Positiv und Negativ/Maske) oder mehrere
  Motive. Ungeschnitten gemountet ergeben sie weisse Kästchen, türkise Blöcke oder
  Strichgerippe. Vor dem Einsatz jedes Sheet-PNG **ansehen**, nicht der frame-map-Prosa
  vertrauen — sie war an zwei Stellen nachweislich falsch.
- **rtk kürzt auch Redirect-Ausgaben.** Diffs via `rtk proxy bash -c '{ … } > datei'` bauen
  und mit `grep -c truncated` prüfen.

## Referenzen

- Bindende Spec: `docs/design/pyramid-polish-spec.md`
- Contract: `docs/design/deep-sea-sprite-hydration-contract.md`
- Design: `docs/design/pyramid-maya-design.md`, `docs/design/tiefsee-fischrennen-design.md`
- Quellenmaterial (überholt): `docs/handoff/pyramid-polish-spec-{agy,grok,minimax}.md`
