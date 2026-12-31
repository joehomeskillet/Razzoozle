# Das Designmanifest von Razzoozle

[English](MANIFEST.md) · [Masse und Tokens](../../design.md)

## Für wen wir gestalten

Eine Schulklasse, eine Familie oder ein Verein spielt gemeinsam ein Quiz. Wer in der letzten Reihe sitzt, muss die Frage aus 8 Metern lesen können. Auf jedem Handy muss sofort klar sein, wohin man tippt. Niemand soll die Ansicht erklären müssen.

## Was uns leitet

- Der Inhalt steht ohne Karte direkt auf der Fläche.
- Jede Tafel hat eine Aussage.
- Zwei Flächen teilen sich eine Kante.
- Jede Farbe hat eine Aufgabe.
- Raz und Zoo reagieren, der Text erklärt.
- Wir verspotten nie eine falsche Antwort.
- Im Zweifel lassen wir etwas weg.

![Sketch: Aus kleinen Marken auf einer Karte werden nummerierte Zeilen über die ganze grüne Fläche.](manifest/surface.webp)

_Sketch · Die Schritte der Lösung beginnen an derselben linken Kante._

## Zwölf Regeln der Formensprache

| Nr. | Element | Regel |
| ---: | --- | --- |
| 1 | Ecken | 0 px, wo Flächen, Kacheln, Zeilen oder Leisten an eine Kante stossen. 4 px (0,25 rem) für frei stehende Knöpfe, Felder, Fenster, Menüs, Bilder und Marken. |
| 2 | Kreise | Rund sind nur Avatare, Augen, Figuren, die Antwortform ●, Radiopunkte und Reglergriffe. Beim Schalter hat die Spur 4 px Radius und der Griff 2 px. |
| 3 | Linien | 2 px in `--ink` zwischen Flächen und für die Auswahl, `--ink-subtle` um Bedienelemente. Am Beamer gilt `--stage-line` (3–4 px). Nur zwischen Listenzeilen im Manager gilt 1 px in `--line`. |
| 4 | Tiefe | Ein Schleier und ein Rand von 2 px heben ein Fenster ab. Flächen bleiben flach. |
| 5 | Flächen | Höchstens 2 Flächen teilen sich 1 Kante. Weiss zum Antworten und Arbeiten, Tag für Fragen, Nacht vor, zwischen und nach den Runden. |
| 6 | Aktionen | Der einzige Hauptknopf ist gefüllt, auf dunklem Grund ohne Rand. Nebenaktionen haben 2 px Rand. Textaktionen sind 2 px dick mit 4 px Abstand unterstrichen. Schriftgewicht 600 und Höhe 44 px, am Handy 48 oder 54 px. |
| 7 | Symbole | Lucide mit eckigen Enden und spitzen Verbindungen. Strichstärke 2 im Manager, 3 im Spiel. Nur die 4 Antwortformen und die Figurenzeichnungen sind gefüllt. Der Funkelstern steht nur für KI. |
| 8 | Haken und Kreuz | Schriftfarbe, Strichstärke 4 und Höhe 0,9 em. Das Zeichen steht ohne Kreis rechts in der Zeile oder vor dem Urteil. Kästchen und Radiopunkte dienen nur der Auswahl. |
| 9 | Marken und Ränge | Rechteck mit 4 px Ecken, 24 px hoch (am Beamer 1,25 em), 8 px Innenabstand, Gewicht 600 und `surface-3` oder Statusfarbe. Der Rang steht links als blosse Ziffer. Teams erhalten eine ganze Zeile in ihrer Farbe. |
| 10 | Farbe | Grün bedeutet richtig. Gelb (`--color-accent`) markiert die Plätze 1–3. Im Manager ist die Hauptaktion auch auf Weiss gelb, wenn sie ein Spiel startet oder einen Vorschlag übernimmt. Auf Nacht gilt `--sonne` für Hauptaktion und Fokus. Rot bedeutet falsch oder löschen, Blaugrau zeigt einen Zustand. |
| 11 | Schrift | Rubik 500, 600, 700, 800. Am Handy gelten 7 Schriftklassen, am Beamer die Stufen unten und im Manager 14, 16 oder 20 px (12 px nur in Marken). Text steht links. Nur Podest, Namen im Warteraum und Bilder stehen mittig. |
| 12 | Bewegung | Kurve `--ease-console`. 150 ms für Farbe und Druck, 240 ms für Flächen und Fenster, 600 ms für Zahlen und Balken. Beim Drücken wird die Farbe eine Stufe dunkler. Nur Raz und Zoo hüpfen. |

## Drei Flächen

**Handy.** Das Handy gibt die Form vor. Frage und nächste Aktion bleiben auch bei offener Tastatur erreichbar. Im Live-Spiel, im Solo und beim Üben bleiben Textpositionen, Bedienelemente und Reihenfolge aus 10.3 erhalten. Ein Bild nutzt freien Platz oder verschwindet.

**Beamer.** Die Hauptaussage ist mindestens 50 % grösser als alles andere. Bei 1366 × 768 gelten 92 px für einen Titel, 69 px für eine kurze Frage, 54 px für eine Zeile und mindestens 26 px für Publikumstext. Beim Einblenden der Antworten bleibt die Frage stehen. Die Kacheln bleiben bis zur Auflösung am selben Ort. Die Kante halbiert die Fläche unter der Kopfzeile und weicht nur bei Platzbedarf. Ein Balken füllt sich oben über die ganze Breite von links nach rechts. Voll heisst, die Zeit ist um.

![Sketch: Die Frage bleibt stehen, wenn darunter vier Antwortkacheln erscheinen. Oben läuft der Zeitbalken über die ganze Breite.](manifest/projector.webp)

_Sketch · Lesen und Antworten am Beamer._

**Manager (10.5).** Unter **Quiz** verwaltest du in **Meine Quiz** deine Quiz und bereitest das nächste Spiel vor. Jedes Quiz hat ein Titelbild. Links steht die Liste, rechts stehen die Details zum gewählten Eintrag. Auf schmalen Bildschirmen öffnen sich die Details von unten. Die Hauptaktion steht bei den Details. Gelb steht für den Spielstart oder das Übernehmen eines Vorschlags.

Die Formen bleiben kantig. Eine Linie trennt die Zeilen, ein Balken links markiert die Auswahl. Filter stehen in eckigen Segmenten, Textaktionen sind unterstrichen. Der Editor hat Spalten ohne Karten.

![Sketch: Eckige Filtersegmente ersetzen Pillen. Ein dunkler Rand markiert die gewählte Quelle.](manifest/filters.webp)

_Sketch · Quellenwahl im Manager._

## Raz und Zoo

Raz ist eine neugierige, leicht geneigte türkise Fragekarte. Raz wartet, liest und schaut zur Lösung. Zoo hat einen runden orangefarbenen Rücken und eine flache Unterkante. Zoo jubelt. Augen, Haltung, Hände und Requisiten erzählen die Geschichte. Beide haben weder Mund noch Nase noch Brauen.

Pro Ansicht gibt es höchstens eine Szene. Beim Einstieg steht Raz links und Zoo rechts. Sie dürfen im Warteraum, in Pausen, bei Hinweisen, in leeren Listen, im Rückblick und am Schluss auftreten. Sobald der Server die Antwort bestätigt, sehen alle dieselbe neutrale Reaktion.

Beim Lesen, Antworten, in der gemeinsamen Auflösung und in der Zwischenrangliste fehlen beide. Ihre Farben könnten eine Antwort nahelegen. Antwortkacheln, Lösungstext, Teamfarben und QR-Codes bleiben frei. Die Figuren verraten nie einen privaten Rang.

Am Handy schauen Raz und Zoo gross und angeschnitten über die Kanten herein. Nach der Abgabe blicken beide nach vorn. In der Pause lehnen sie sich aneinander.

Beim Urteil steht das Bild still. Bei «Richtig» jubelt Zoo von unten herein. Bei «Leider falsch» schaut Raz hinter der Lösung hervor. Niemand lacht. Bei Teilpunkten winkt Raz, bei abgelaufener Zeit wartet Raz.

Am Schluss schaut Raz von oben auf die Punkte. Auf Platz 1 trägt Zoo eine Krone. Die angeschnittene Kachel sitzt rechts neben der Ziffer. Bei Teams genügt das Wappen. In der Sammlung blickt Raz auf die Zahl der Trophäen.

![Sketch: Zoo hebt am unteren Rand beide Arme. Raz schaut über die Lösung «Bern». Neben der 1 trägt Zoo eine Krone.](manifest/verdict.webp)

_Sketch · Richtig, falsch und Platz 1 am Handy. Text und Ziffern bleiben frei._

**Trophäen und Spielzeichen** sind quadratische Kacheln mit 0 px Radius. Die Stufenfarbe reicht bis zum Rand. Jede Kachel zeigt Raz oder Zoo im Anschnitt und einen grossen Gegenstand in Tinte. Oben links zeigen 1 bis 4 kleine Quadrate die Stufe. Eine neue Trophäe ersetzt die Figur auf der Ergebnistafel.

![Sketch: Vier Kacheln mit Sanduhr, Zielscheibe, Glocke und Krone. Von links nach rechts kommt jeweils ein kleines Quadrat dazu.](manifest/trophies.webp)

_Sketch · Die vier Stufen lassen sich auch ohne Farbe unterscheiden._

Die Projektleitung lieferte die Zeichnungen am 30. Dezember 2026 im Archiv `Razzoozle-Claude-Code-v3.zip`. Version 3.1.0 ergänzt Vektorgeneratoren für dieselben Zeichnungen und Gesten. Die Lizenz der Zeichnungen ist noch offen. Die MIT-Lizenz des Codes gilt nicht für die Zeichnungen.

## Farbe, Schrift, Bewegung und Barrierefreiheit

Semantische Tokens erhalten die Farben und Logos der Schulen. Text nutzt den passenden Kontrasttoken der Fläche. Jede Antwortfarbe hat eine Form (▲ ◆ ● ■) und einen Text. Am Beamer kennzeichnet Grün die Lösung. Nur das eigene Handy sagt, ob die Antwort richtig war.

Text bleibt bei 200 % Zoom lesbar. Bedienelemente haben zugängliche Namen, sichtbaren Tastaturfokus und Trefferflächen von mindestens 44 × 44 px. Dekorative Bilder bleiben ausserhalb der Lesereihenfolge.

Eine Geste läuft einmal nach dem bestätigten Ereignis. Bei reduzierter Bewegung, nach einem Verbindungsunterbruch und in wiederhergestellten Spielen steht ein Standbild. Das Spiel läuft weiter, auch wenn das Bild nie lädt.

## Was wir weglassen

- Schatten, Verläufe und Glanz täuschen Tiefe vor, wo eine Linie den Inhalt bereits trennt.
- Pillen verwischen den Unterschied zwischen Beschriftung und Knopf. Bei Glasflächen hängt der Kontrast vom Hintergrund ab.
- Emojis sehen je nach Gerät anders aus und sind als Symbole unzuverlässig.
- Dekorative Landschaften nehmen der Frage Platz. Vierzackige Funkelsterne würden eine KI-Aktion andeuten.

## Vor jeder neuen Ansicht

- Was soll die letzte Reihe aus 8 Metern zuerst lesen?
- Erkennt man auf einem kleinen Handy mit offener Tastatur die nächste Aktion?
- Bleiben Worte und Formen ohne Farbe, Bilder oder Bewegung verständlich?
- Lässt sich die Ansicht allein mit der Tastatur bedienen und der Fokus bei 200 % Zoom verfolgen?
- Was können wir streichen, ohne Antwort, Lösung oder nächsten Schritt zu verlieren?

## Stand

**10.3** führte das Farbkonzept, den Handy-Client und den Manager mit dem Frageneditor ein.

**10.4** bringt Raz und Zoo, neue Avatare und Trophäenkacheln sowie eckige Formen. Der Beamer folgt dem Aufbau des Handys. Die Skizzen zeigen diese Gestaltungsregeln.

**10.5** bringt den neu aufgebauten [Manager](MANAGER_WORKSPACE.md), wählbare Titelbilder und Raz als App-Symbol.
