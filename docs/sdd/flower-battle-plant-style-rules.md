# Pflanzen-Zeichenstil — verbindliche Regeln (Phase-1c)

Status: accepted, 2026-08-04. Ergänzt
[flower-battle-plant-render-contract.md](./flower-battle-plant-render-contract.md).
Die Maschine steht — Skelett, Teil-Geometrie und Ansicht zeichnen bereits. Was
fehlt, ist der Zeichenstil. Dieses Dokument liefert ihn als Zahlen, nicht als
Adjektive.

## Ausgangslage

Der erste Durchgang sieht nach Clipart aus. Der Auftraggeber hat drei Punkte
markiert:

1. **Es gibt nirgends eine Kontur.** Der grösste Einzelhebel.
2. **Die Blüte ist ein Stern**, fünf harte Zacken, statt einer Blume.
3. **Blätter und Stängel sind zu dürftig** — grüne Stummel an einem dünnen
   geraden Strich.

Der **Topf ist ausdrücklich nicht Teil dieses Durchgangs**. Er bleibt, wie er
ist.

Stilvorbild ist Adventure Time — als Stilrecherche, nicht als Kopie. Keine
konkreten Figuren, keine Serienassets, keine Logos. Die Pflanze muss ein
eigenständiges Razzoozle-Asset bleiben.

## Regel 1 — Kontur

- Strichstärke **5–8 % der Objektbreite**, Richtwert 6 %, absolut mindestens
  4 px bei der Zielauflösung.
- **Konstant**, nicht proportional zur Teildicke. Am dünnen Stängel bleibt sie
  in Pixeln gleich — genau das gibt ihm optisches Gewicht.
- `lineCap` und `lineJoin` auf `round`. Keine spitzen Ecken an Strichenden.
- Innere Trennlinien (zwischen Blütenblättern, Blattadern) bei **65–80 %** der
  Aussenkontur.
- Reihenfolge: erst füllen, dann Kontur darüberziehen. Das umgeht die
  versionsabhängige Ausrichtung der Strichmitte in PixiJS.

**Abweichung von der Recherche, bewusst:** Die Vorlage verlangt reines Schwarz
`#000000`. Das Projekt verbietet hartkodierte Hex-Werte, und Cream-Flat
arbeitet mit `ink` statt Schwarz. Die Konturfarbe kommt deshalb als **Token
über die Optionen herein** (`palette.ink`), nicht als Literal im Code. Wer den
Ton später abstimmen will, tut das an einer Stelle.

## Regel 2 — Blüte statt Stern

- Blütenblätter als **Bezierkurven ohne scharfe Ecken**. Keine Zacken, keine
  geraden Kanten, keine Spitzen.
- Radius entlang des Umfangs variiert **±15–25 %** statt perfektem Kreis.
- Linke und rechte Kurvenhälfte eines Blütenblatts weichen in den
  Kontrollpunkten um **15–30 %** voneinander ab. **Nie Spiegelsymmetrie** —
  das ist laut Recherche der auffälligste Stilbruch.
- Höchstens **ein bis zwei Wendepunkte pro Pfad**. Mehr liest sich als Detail,
  nicht als Form.
- `petalCount` bleibt bei 5–7 wie im Render-Vertrag.

## Regel 3 — Blätter und Stängel

- Blatt als **Tropfenform**, Breite zu Länge **1 : 2,0–2,5**, Richtwert 1 : 2,2,
  bauchig statt lanzettlich.
- Etwa **25 % Asymmetrie** in den Kontrollpunkten je Blatt.
- Stängel als **eine S-Kurve**, Achsneigung **12–25°**. Nie exakt senkrecht.
  Jenseits von 35° kippt es ins Instabile, ausser eine gegenläufige Krümmung
  im oberen Drittel fängt es auf.
- Verhältnis Blüte zu Stängeldicke **6 : 1 bis 10 : 1** — die Kopflastigkeit
  ist Absicht und trägt den Charakter.
- Stängellänge zu Blütendurchmesser **1,2 : 1 bis 1,8 : 1**.

## Regel 4 — Farbe

- **Ein flacher Ton** je Teil, optional **ein** Schattenton.
- Der Schattenton verschiebt gegenüber der Grundfarbe: Farbton **+5–10°**,
  Sättigung **+10–15 %**, Helligkeit **−15–25 %**.
- Hartes Cel-Shading — klare Kante, kein Verlauf. Der Schatten sitzt unten und
  an der Kontur.
- Gedämpfte Pastell- und Erdtöne, dazu gesättigte Akzente. Keine 100-%-Kanäle.
- Alle Farben kommen weiterhin über die Optionen aus dem Token-System. Die
  Schattenableitung rechnet auf dem hereingereichten Ton, sie erfindet keinen.

## Was diesen Stil kaputtmacht

Die Recherche nennt fünf Fehler; der erste Durchgang hat vier davon begangen:

- perfekte Symmetrie
- fehlende, farbige oder zu dünne Kontur
- gerade Linien und perfekte Geometrie
- jeder Verlauf, Filter oder jede Textur
- zu viele Zacken und Details

## Umsetzbarkeit

Alles davon ist mit reinen Bezierpfaden, `fill()` und anschliessendem
`stroke()` in PixiJS erreichbar. Keine Textur, kein Verlauf, kein Filter, keine
neue Abhängigkeit. Es gibt kein Stilmerkmal in dieser Liste, das eine
Annäherung nötig macht.

## Herkunft und Belastbarkeit

Recherchiert über agy mit `gemini-3.6-flash-high`. Das Modell nennt als
Grundlage Designprinzipien von Andy Ristaino und Phil Rynda (einfache, weiche,
organische Formen) sowie Nick Jennings (Farbpalette und Art Direction), gibt
aber **keine URLs oder wörtlichen Zitate** an. Die Regeln sind damit plausibel
und in sich stimmig, aber nicht einzeln gegen eine Quelle nachprüfbar. Sie
gelten hier als Arbeitsgrundlage, nicht als belegte Lehre — wenn eine Regel im
Ergebnis schlecht aussieht, gewinnt das Auge.

---

## Korrekturen aus echten AT-Referenzen (Owner-Material, 2026-08-04 spät)

Der Owner hat 14 echte Adventure-Time-Stills und -Hintergründe geliefert
(`docs/attachments/2026-08-04/at-ref-*.{png,webp}`). Sie **korrigieren** die
recherchierten Regeln in vier Punkten — bei Widerspruch gewinnen ab jetzt die
Referenzen:

1. **Konturstärke ist EBENEN-abhängig, nicht uniform.** Dicke Ink-Konturen
   tragen nur Vordergrund-Elemente (Figuren, Requisiten, die Team-Pflanze).
   Mittelgrund-Bäume: dünne dunkle Linie. Ferne Berge/Hügel/Wolken: dünne
   Linie in einem **abgedunkelten Ton der eigenen Füllfarbe**, nie Schwarz.
   Die bisherige 5–8-%-Regel gilt unverändert NUR für den Vordergrund.
2. **Wolken:** weiß bis blass-lavendel, dünne gedämpfte Kontur
   (grau-lavendel), bauschige Scallop-Form oder schmale Schlieren. Sparsam —
   der Himmel ist eine große offene Fläche, Wolken sammeln sich am Horizont
   oder treiben vereinzelt. NIE eine durchgehende Bank, nie dicke schwarze
   Umrandung.
3. **Sonne: In KEINER der 14 Referenzen existiert eine Sonne mit Strahlen.**
   AT-Himmel sind sonnenlos oder zeigen höchstens eine schlichte Scheibe.
   Unsere Sonne bleibt als Spiel-Anker (Sonnenpunkte!), aber als **einfache
   Scheibe mit dünner Kontur — ohne Strahlenkranz.**
4. **Palette:** Himmel satt cyan/blau (die „gedämpfte Pastell"-These der
   Erstrecherche ist für den Himmel falsch), Hügel in gestaffelten flachen
   Grüntönen mit je eigener Nuance und sparsamen Gras-Tick-Strichen, Berge
   als schlichte Dreiecke in Mauve-Grau mit Schneekappe. Die Herbst-Referenz
   (at-ref mit orangen Kronen) ist direkte Vorlage für die Season-Matrix.
