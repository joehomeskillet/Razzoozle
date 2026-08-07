# Pyramid Structure — Frame Map (pyramid-scene-bg.png)

Koordinaten für `pyramid-scene-bg.png` (1920×1080), gemessen für ein Folge-WP,
das Kletterer-Figuren auf die Treppenstufen setzt. Alle Y-/X-Werte in Prozent
der Bildbreite/-höhe (0% = links/oben), gemessen per Pixel-Farbanalyse
(stone-tone-Klassifikation der Originalgrafik, Cross-Check linke/rechte
Pyramidenkante) + visueller Verifikation an gezoomten Crops. Toleranz ±1-2%
für die oberen 5 Stufenkanten, ±3% für die unteren 2 (dort überschneiden sich
Pyramiden- und Dschungel-Randfarben leicht).

**Diese Datei wurde für das neue, nahtfreie 1920×1080-Bild komplett neu
vermessen** (WP pyrbg-1, 2026-08-07) — siehe „Herkunft der Koordinaten"
unten. Alle Koordinaten der Vorversion (die mit Randstreifen-Erweiterung auf
1920px verbreiterte, mit Nahtkanten bei x=210/1710 behaftete Grafik) sind
ungültig und wurden ersetzt.

## Referenzpunkte

| Merkmal | Y (% Höhe) | Notes |
|---|---|---|
| Horizontlinie (Wiese beginnt) | **82.2%** | durchgehend über volle Breite, deckt sich mit Pyramidenbasis |
| Pyramidenbasis | **82.2%** | Fuß der untersten Stufe trifft auf die Wiese |
| Tempelplattform (Basis, wo die Treppen enden) | **25.5%** | Übergang gestufter Pyramidenkörper → Tempel-Podest (Doppeltür-Fassade) |
| Tempeldach (oberste Kante, Deko-Referenz) | **11.0%** | First des obersten Dachrand-Rolls |

X-Mitte der Pyramide (Symmetrieachse, aus dem Mittel über 541 Bildzeilen im
stabilen Rumpfbereich y=283..823 gemittelt, Stdev 0.8%; an den 7 Stufenkanten
unabhängig re-verifiziert, dort 51.3–51.6%): **51.2%** der Breite
(≈ x=983px bei 1920px).

> **Plausibilitätscheck-Hinweis:** Die Vorab-Schätzung im WP nannte ≈50,4% für
> die Symmetrieachse. Die tatsächliche Messung (zwei unabhängige Methoden:
> Vollzeilen-Mittel über den Pyramidenkörper UND separate Messung an jeder
> der 7 Stufenkanten) konvergiert konsistent auf 51.2–51.6% und deckt sich
> exakt mit der in der Vorversion dieser Datei dokumentierten Achse (51.2%,
> dort ebenfalls unabhängig gemessen) — plausibel, weil der horizontale
> Bildinhalt durch den reinen Y-Crop unverändert bleibt. Die Pyramidenbasis
> (82.2%) deckt sich dagegen eng mit der WP-Vorab-Schätzung von ≈82%.

## Sichtbare Stufenkanten

**7 sichtbare Stufenkanten** (gegenüber 8 in der Vorversion — der neue
Crop-Ausschnitt (y=700..1780 des 1920×1920-Renderings statt vormals
y=420..1500 eines 1500×1500-Renderings) zeigt einen größeren, unmarkierten
Basis-Tread zwischen der letzten Stufenkante und der Wiese; per visueller
Kontrolle am Bildausschnitt y=770–890 über die volle Breite verifiziert, dass
dort **keine** weitere Kante existiert, siehe Messmethode). Reihenfolge oben
(Tempel) → unten (Wiese):

| # | Y (% Höhe) | X-Ausdehnung (% Breite) | Notes |
|---|---|---|---|
| 1 | 29.6% | 33.3% – 69.9% | oberste Stufe, direkt unter der Tempelplattform |
| 2 | 35.8% | 30.6% – 72.7% | |
| 3 | 41.9% | 26.6% – 76.5% | |
| 4 | 48.1% | 22.3% – 80.4% | |
| 5 | 54.2% | 16.7% – 86.5% | |
| 6 | 62.6% | 11.0% – 92.2% | |
| 7 | 71.5% | 5.1% – 97.9% | unterste/breiteste markierte Stufe; von hier bis zur Wiese (82.2%) folgt ein hoher, kantenloser Basis-Tread ohne weitere Stufenkante — ±3%, da dieser Bereich in den unteren ~5% mit Dschungel-Randfarben überlappt |

**Messmethode:** Pro Bildzeile wurde ein zusammenhängender Lauf von
Pyramiden-Steinfarben (`#7D766A #C0BCB1 #A59D8F #63594D #B3AB9E #E9E4DC` —
identische Palette wie in der Vorversion, im neuen Bild erneut per
Histogramm bestätigt) gesucht (min. 15px Lauflänge) → ergibt linke/rechte
Kante der Pyramide pro Zeile. Da die Zeile exakt an einer Stufenkante durch
die dunkle Umrisslinie der Stufennase kontaminiert ist (Kante liegt
systematisch zu weit innen), wurde die X-Ausdehnung 5px unterhalb jeder
erkannten Kante abgetastet (im sauberen, geraden Bereich der jeweiligen
Stufenoberfläche); die Kanten-Y-Position selbst stammt aus dem
Sprung-/Bevel-Übergang (Breiten-Sprung im Zeilen-Scan, gegen die helle
Stufennasen-Bevel-Farbe an zwei Referenz-Spalten links/rechts der
Symmetrieachse kreuzgeprüft). Alle 7 Kanten wurden zusätzlich visuell an
gezoomten Crops mit Pixel-Lineal bestätigt (Bevel-Kante exakt auf der
gemessenen Zeile).

## Herkunft der Koordinaten

Alle Messungen stammen aus `source/211685_maya-pyramids.svg`, gerendert via
`scripts/build-pyramid-backdrop.sh`:

1. `rsvg-convert -w 1920 -h 1920 211685_maya-pyramids.svg` (natives 1:1
   Rendering, keine Randverbreiterung).
2. Crop auf `(0, 700, 1920, 1780)` → 1920×1080.

Das Skript ist deterministisch (identischer MD5 bei wiederholtem Lauf) und
ersetzt die vormalige, in `source/LICENSE-SOURCES.md` nur als Prosa
festgehaltene und mit sichtbaren Nahtkanten (x=210/1710) sowie ausgewaschenen
Randstreifen behaftete Erzeugung. Die Werte in dieser Datei beziehen sich
ausschließlich auf dieses neue, nahtfreie 1920×1080-Rendering — siehe
`source/LICENSE-SOURCES.md` §„Pyramid-Scene-Background" für die volle
Herleitung inkl. Nahttest-Beleg.
