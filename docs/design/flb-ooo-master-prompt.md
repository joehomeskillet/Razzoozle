# Flower Battle — Land-of-Ooo-Master-Vorgabe (bindend)

Status: BINDEND, Owner-Direktive 2026-08-05. Ziel-Mockup:
`docs/attachments/2026-08-05/ooo-master-mockup.webp` — es IST die Vorlage;
bei Widerspruch zwischen früheren Regeln/Referenzen und diesem Dokument
gewinnt dieses Dokument. Ausdrücklich vom Owner so entschieden:
„Widersprüche werden zugunsten dieser Vorlage entschieden."

**Supersedes im Detail (Änderungen gegenüber flower-battle-plant-style-rules.md):**
- **Sonne: einfache gelbe Scheibe MIT klaren schlichten Strahlen** (dünne
  Strichstrahlen wie im Mockup) — hebt die „keine Strahlen"-Korrektur aus den
  AT-Referenzen auf. Owner-Mockup > Referenz-Ableitung.
- **Berge: NEUES dominantes Hintergrund-Element.** Stilisiert spitz bis
  leicht gerundet, violett-blau bis lavendel, klare Schneehauben, leichte
  Outline. Existiert heute nicht — eigenes Bau-Paket.
- Himmel: weicher flacher Gradient (statt Vollton).
- Alles Übrige aus den Stilregeln + Ebenen-Kontur-Regel bleibt gültig.

Der vollständige Owner-Prompt folgt unverändert:

---

## Ziel
Die aktuelle Flower-Battle-Welt soll bewusst und ungeniert näher an die
klassische Adventure-Time-Landschaftsästhetik (Land of Ooo) heranrücken.
Nicht „leicht inspiriert". Sondern: klare, erkennbare DNA von
AT-Landschaften — ohne Treehouse, ohne Charaktere, ohne Candy-Kingdom-Kitsch,
aber mit der gleichen zeichnerischen Haltung.

Harte Grenze: Top-Bar, Bottom-Team-Cards und alle UI-Controls bleiben
stilistisch und strukturell exakt wie bisher. Nur die In-World-Szene + Assets.

## Harte Leitplanken
- Top-Bar und Bottom-Team-Cards (blue/red/yellow/green) bleiben 1:1.
- Presenter-Funktionalität, Gameplay-Logik, Teamstände, Safe Areas bleiben.
- Kein Treehouse. Keine neue Informationsarchitektur.
- UI darf nur minimal eingebettet werden; Look der Controls unverändert.

## Visuelle Ziel-DNA
- Dicke, saubere Cartoon-Outlines (nicht dünn und digital-clean)
- Flache Farbflächen + max. 1–2 harte Cel-Schatten pro Objekt
- Organische, leicht gummiartige/unperfekte Silhouetten
- Berge episch und stilisiert (nicht generisch Low-Poly)
- Bäume/Büsche mit ikonischer Formensprache (runde schwere Kronen,
  leicht unregelmäßige Stämme)
- Vorder-/Mittel-/Hintergrund klar lesbar und farblich gestaffelt
- Weniger Asset-Pack-Look, mehr handgezeichnete Kohärenz

## Landschaftselemente (Priorität)
| Element | Anforderung |
|---|---|
| Berge | Dominant im Hintergrund, violett-blau bis lavendel, Schneehauben, leichte Outline, blickführend |
| Himmel | Weicher flacher Gradient |
| Wolken | Große weiche unregelmäßige Puffy-Clouds |
| Sonne | Einfache gelbe Scheibe mit klaren Strahlen — nicht zu detailliert |
| Hügel | Sanft rollend, 2–3 Grün-Abstufungen, klare Konturen |
| Bäume | Mehrere Varianten: hoch/schlank mit runden Kronen + kompakt/schwer; Stämme leicht verbogen |
| Büsche | Runde klumpige Silhouetten, oft mit kleinen weißen Blüten |
| Zaun | Weißer, etwas unregelmäßiger Holzzaun |
| Boden/Gras | Flache Flächen + Grasbüschel und Steine als Deko |
| Pflanzen | Einheitliche Outline-/Cel-Logik, klar lesbare Growth-Stages |

## Vermeiden
Realistische Texturen · weiches modernes Soft-Shading · generische
Cute-Indie-Assets · symmetrische sterile Anordnungen · Treehouse.

## Assets
Wenn Bestand stilistisch nicht hart genug: AI-Konzept → beste Variante →
saubere editierbare SVG (klare Layer, begrenzte Palette) → an gemeinsame
Anker/Bounds/Growth-Regeln anpassen. Werkzeuge (Inkscape CLI, potrace,
svgcleaner, scour, ImageMagick) erlaubt, Installation dokumentieren.

## Regeln
Bestehende Pipeline respektieren · kleine Refactors > große Umbauten ·
Performance (kein Filter-Overkill) · offene Aufgaben auf diese Richtung
umbiegen · Vorher/Nachher-Screenshots + Entscheidungs-Doku.

## Arbeitsreihenfolge
1. Bestandsaufnahme + laufende Aufgaben einsammeln und priorisieren
2. Stil-Konflikte gegen diese Vorlage entscheiden
3. Berge, Himmel, Hügel, Bäume, Zaun, Pflanzen auf die härtere AT-DNA
4. Fehlende Assets als SVGs neu bauen (AI + Vector-Workflow)
5. Screenshots + Dokumentation

Bei Variantenwahl gewinnt die Variante, die am dreistesten und klarsten nach
Adventure-Time-Landschaft aussieht und trotzdem die UI respektiert.
