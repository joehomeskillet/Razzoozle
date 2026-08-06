# Pyramid Structure — Frame Map (pyramid-scene-bg.png)

Koordinaten für `pyramid-scene-bg.png` (1920×1080), gemessen für ein Folge-WP,
das Kletterer-Figuren auf die Treppenstufen setzt. Alle Y-/X-Werte in Prozent
der Bildbreite/-höhe (0% = links/oben), gemessen per Pixel-Farbanalyse
(stone-tone-Klassifikation der Originalgrafik, Cross-Check linke/rechte
Pyramidenkante) + visueller Verifikation an gezoomten Crops. Toleranz ±1-2%
für die oberen 6 Stufenkanten, ±3% für die unteren 2 (dort überschneiden sich
Pyramiden- und Dschungel-Randfarben leicht).

## Referenzpunkte

| Merkmal | Y (% Höhe) | Notes |
|---|---|---|
| Horizontlinie (Wiese beginnt) | **75.7%** | durchgehend über volle Breite, deckt sich mit Pyramidenbasis |
| Pyramidenbasis | **75.7%** | Fuß der untersten Stufe trifft auf die Wiese |
| Tempelplattform (Basis, wo die Treppen enden) | **30.1%** | Übergang gestufter Pyramidenkörper → Tempel-Podest |
| Tempeldach (oberste Kante, Deko-Referenz) | **20.4%** | First des Podest-Dachrands |

X-Mitte der Pyramide (Symmetrieachse, aus Basiszeilen-Mittelwert mehrerer
Reihen gemittelt): **51.2%** der Breite (≈ x=983px bei 1920px).

## Sichtbare Stufenkanten

**8 sichtbare Stufenkanten** (Zahl per Doppel-Scan linke+rechte Pyramidenkante
verifiziert; 6 davon exakt deckungsgleich zwischen linkem und rechtem Scan,
die untersten 2 nur einseitig sauber erfassbar da dort die Jungle-Büsche
farblich mit dem Pyramidenstein überlappen). Reihenfolge oben (Tempel) → unten
(Wiese):

| # | Y (% Höhe) | X-Ausdehnung (% Breite) | Notes |
|---|---|---|---|
| 1 | 35.0% | 37.1% – 65.4% | oberste Stufe, direkt unter der Tempelplattform |
| 2 | 39.4% | 33.9% – 68.1% | |
| 3 | 44.0% | 30.9% – 71.3% | |
| 4 | 48.8% | 28.9% – 74.5% | |
| 5 | 54.4% | 24.0% – 78.4% | |
| 6 | 60.8% | 19.7% – 82.6% | |
| 7 | 68.1% | 19.4% – 79.2% | ±3% — X-Ausdehnung hier durch Jungle-Rand leicht unterschätzt |
| 8 | 74.3% | 15.1% – 89.0% | ±3% — unterste/breiteste Stufe, Basis-Tier; X-Ausdehnung teils vom Dschungel-Rand mitgemessen |

**Messmethode:** Pro Bildzeile wurde ein zusammenhängender Lauf von
Pyramiden-Steinfarben (`#7D766A #C0BCB1 #A59D8F #63594D #B3AB9E #E9E4DC`)
gesucht (min. 15px Lauflänge) → ergibt linke/rechte Kante der Pyramide pro
Zeile. Die helle Stufenkanten-Farbe `#E9E4DC` (rechte, "lichte" Pyramidenseite)
bzw. `#B3AB9E` (linke, beschattete Seite) wurde je 14px innerhalb dieser Kante
abgetastet; ein Wechsel zu dieser Farbe markiert eine Stufenkante. Beide Seiten
wurden unabhängig gescannt und gegeneinander verifiziert.

## Herkunft der Koordinaten

Alle Messungen stammen aus `source/211685_maya-pyramids.svg`, gerendert via
`rsvg-convert -w 1500 -h 1500`, vertikal beschnitten auf die unteren 1080px
(Y=420..1500 im 1500px-Original) und danach mittig auf 1920px Breite
erweitert (siehe `source/LICENSE-SOURCES.md` §„Pyramid-Scene-Background“ für
die volle Herleitung). Die X-Prozentwerte oben beziehen sich bereits auf das
finale 1920px-Canvas (Original-Content sitzt bei x=210..1710).
