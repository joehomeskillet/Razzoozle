# Star Brand – Design-Spezifikation

Diese Spezifikation bündelt die Design-Reviews für Epic #1155 und die Assets unter `docs/attachments/2026-08-04/`: Stern-Silhouette, Stern-Maskottchen mit Augen und vollständige Razzoozle-Wortmarke. Bestehende Kern-, Spiel-, Status- und Tier-Tokens bleiben byte-identisch. Neue Farbwerte liegen ausschließlich im Namespace `--brand-star-*`.

## Neue Brand-Tokens

Die Werte werden zentral in `packages/web/src/index.css` neben dem vorhandenen `--flower-battle-*`-Präzedenzfall definiert. Komponenten verwenden ausschließlich die daraus erzeugten Tailwind-Utilities beziehungsweise typisierten Token-Zugriffe, nie Hex-Literale.

| Token | Wert | Herkunft | Verwendung | Kontrast und Einschränkung |
|---|---|---|---|---|
| `--brand-star-yellow` | `#FFF525` | Zentroid der dominanten Füllung aus `star-brand-star-plain.webp` | Kanonische Sternfüllung und Silhouette | Etwa 1:1 auf Cream; nie Text oder informative Kontur |
| `--brand-star-highlight` | `#FFFE6A` | Glanzlicht aus `star-brand-star-eyes.webp` | Kleine Highlights innerhalb des Maskottchens | Nur dekorativ |
| `--brand-star-sparkle` | `#FFE40E` | Füllung des kleinen Sparkle-Sterns in `star-brand-logo-full.webp` | Kleine Sterne und Sparkles | Nur dekorativ; keine Text- oder Containerfarbe |
| `--brand-star-ink` | `#3F1F0C` | Dominante Outline aus `star-brand-star-plain.webp`; dunkelster verifizierter Wert der Asset-Bandbreite | Einzige kanonische Brand-Outline sowie zulässige Brand-Textfarbe | 13.18:1 auf `#F4F1EA`; alle neuen Vektorvarianten darauf normalisieren |
| `--brand-star-halo` | `#F0E5CE` | Dokumentierte visuelle Näherung des Cream-Rings zwischen Motiv und Outline | Sticker-Ring in großen Logo- und Badge-Assets | Kein Fließtext; vor finalem Vektorexport nochmals gegen Quelldatei prüfen |
| `--brand-star-iris` | `#C75AE5` | Exaktes Sample aus den „OO“-Irisringen der Vollmarke | Iris, kleine Akzentflächen und markennahe Illustrationen | 3.09:1 auf Cream; nie Fließtext. Nicht mit `--color-primary` gleichsetzen |
| `--brand-star-bubble-cyan` | `#4CC7F0` | Zentroid der blauen Bubble aus der Vollmarke | Gesättigte Logo-Dekoration und Tint-Basis | Nicht als Text freigegeben |
| `--brand-star-bubble-coral` | `#FD996E` | Direktes Sample der linken unteren Bubble | Gesättigte Logo-Dekoration und Tint-Basis | Nicht als Text freigegeben |
| `--brand-star-bubble-pink` | `#ED9FF5` | Direktes Sample der rechten unteren Bubble | Gesättigte Logo-Dekoration und Tint-Basis | Nicht als Text freigegeben |
| `--brand-star-backdrop-cyan` | `color-mix(in srgb, var(--brand-star-bubble-cyan) 20%, var(--color-field-cream))` | Aus Cyan und gefrorenem Cream abgeleitet | Große, ruhige Backdrop-Bubble | Dekoration, nicht Text |
| `--brand-star-backdrop-coral` | `color-mix(in srgb, var(--brand-star-bubble-coral) 18%, var(--color-field-cream))` | Aus Coral und gefrorenem Cream abgeleitet | Sekundäre Backdrop-Bubble | Dekoration, nicht Text |
| `--brand-star-backdrop-pink` | `color-mix(in srgb, var(--brand-star-bubble-pink) 15%, var(--color-field-cream))` | Aus Pink und gefrorenem Cream abgeleitet | Sparsamer tertiärer Backdrop-Akzent | Dekoration, nicht Text |

Die Asset-Outlines streuen real zwischen `#3F1F0C`, `#502608` und `#59290E`. Diese Generierungsvarianz erzeugt keine zusätzlichen UI-Tokens. Neue Vektoren und UI-nahe Brand-Grafiken verwenden einheitlich `--brand-star-ink`; bestehende Rasterbilder dürfen ihre eingebetteten Varianten behalten.

`--brand-star-iris` und das gefrorene `--color-primary: #7c3aed` bleiben getrennt: 25° Hue-Abstand und deutlich andere Helligkeit sind sichtbar. Iris-Lila bleibt auf Logo, Illustration und kleine Akzentfüllungen beschränkt. Primär-Lila bleibt für aktive Navigation und Fokuszustände zuständig; beide Farben dürfen nicht als benachbarte große Flächen erscheinen.

## Regeln je Größenklasse

Die Größenklasse richtet sich nach der endgültigen logischen Renderhöhe im UI, nicht nach Quelldatei-, DPR- oder Exportauflösung.

### Unter 35px: Silhouette

- Eine geschlossene Sternfläche mit `--brand-star-yellow`.
- Keine Augen, Facetten, Highlights, Halo- oder Schoko-Doppelkontur.
- `ConsoleBrand` in `configurations/index.tsx:344`, `ThemePreviewPanel.tsx:166` und `SubmitPage.tsx:51` rendern aktuell mit `h-7`, also 28px. Diese Slots verwenden die Silhouette oder werden bewusst auf mindestens 36px vergrößert.
- Favicons bei 16px und 32px verwenden ausschließlich die Silhouette.
- Sticker-Doppelkonturen sind in dieser Klasse verboten.

### 35–47px: `star-plain`

- Stern ohne Augen, mit Halo und maximal 2px sichtbarer `--brand-star-ink`-Kontur.
- `TrophySticker.tsx:258` rendert den Logo-Slot bei 40px logischer Höhe und `pixelRatio: 2`. Das ergibt 80px im Export, ändert aber nicht die Auswahl der logischen Größenklasse: `star-plain` ist korrekt, `star-eyes` nicht.
- Outline und Halo bleiben auf Logo, Maskottchen und Achievement-Sticker beschränkt. Tabellen, Formfelder, Dialograhmen und Standardbuttons behalten ihre bestehenden Hairline-Borders.

### 48–119px: `star-eyes`

- Maskottchen mit Augen; Iris und Highlight müssen bei Zielgröße noch getrennt lesbar sein.
- `Background.tsx` rendert `theme.logo` und `defaultLogo` aktuell bei 64px. Dieser Slot liegt in der Maskottchenklasse. Eine Vergrößerung auf 96–112px bleibt ebenfalls in dieser Klasse.
- `Room.tsx:143` rendert 48px mobil und 64px ab `md`; beide Größen verwenden `star-eyes`.
- Falls `TrophySticker` ein Augen-Maskottchen unterstützen soll, muss der logische Slot mindestens 48px, empfohlen 56px, hoch werden. Ohne diese Änderung bleibt dort `star-plain`.
- Am Bildlogo in `Background.tsx` existiert aktuell kein Drop-Shadow. Ein Schatten wäre eine neue, gesondert zu begründende Gestaltung und ist nicht Teil dieser Spezifikation.

### Ab 120px: Vollmarke

- Die vollständige Razzoozle-Wortmarke darf erst ab 120px Renderhöhe in einem ausreichend breiten Lockup-Slot erscheinen.
- Primäre Einsatzorte sind `og-image.webp`, Share-Grafiken, Print und bewusst vergrößerte Hero-Flächen.
- Ein 64px-Login- oder Lobby-Slot darf nicht mit der Vollmarke belegt werden.
- Quadratische App- und Maskable-Icons bleiben Maskottchen-Exports; Pixelabmessungen von 192px oder 512px erzwingen keine breite Wortmarke.
- Das Maskottchen liegt bereits innerhalb der Maskable-Safezone. Beim Export darf keine zweite künstliche Innenpolsterung hinzukommen.

### Sticker, Radius und Dekoration

- Schoko-Outline höchstens 2px und nur an Logo, Maskottchen, Achievement-Medaillen oder einem einzelnen Hero-Badge.
- Karten und Dialoge verwenden bestehende `rounded-xl`-Tokens; höchstens Hero-Elemente dürfen `rounded-2xl` verwenden. Tabs, Pills und Badges dürfen `rounded-full`, normale Buttons `rounded-lg` verwenden.
- Sterne erscheinen nicht in Selects, Tabellen, Dialogzeilen oder Standardnavigation.
- Außerhalb eines Brand-Backdrops gilt höchstens ein Sparkle-Akzent pro Hauptseite.

### Brand-Backdrop

Die Presenter-Lobby zeigt seit Release 8.3 zwei grosse, ruhige Augen (`StageEyes` in `CreamBackdrop.tsx`) statt Bubbles und Sparkles. Figuren der Kinder kommen einmal herein und stehen dann still.

Für Login und Spieler-Lobby erhält `CreamBackdrop.tsx` eine Brand-Motivvariante:

- Keine Lucide-Akademieicons und keine `blur(64px)`-Blobs.
- Verwendet werden gefüllte, scharfe Bubbles, Vierpunkt-Sparkles und kleine Sterne.
- Zwei große Bubbles mit 16–22rem Durchmesser verwenden ausschließlich die abgeleiteten 15–20%-Tints.
- Sechs bis zehn randnahe Sparkles oder Sterne dürfen 1–3rem groß und 35–60% opak sein.
- Eine zentrale, ungefähr 44rem breite Inhaltszone hinter Formular, PIN, QR-Code oder Karte bleibt dekorationsfrei.
- Dekoration belegt weniger als 20% des Viewports. Pro Viewport ist höchstens ein großes Element voll gesättigt.
- Gelb bleibt auf Logo, Halo und kleine Sparkles beschränkt. Backdrop-Gewichtung: überwiegend Cyan, danach Coral, zuletzt Pink.
- Manager-Auth verwendet halbe Dichte: höchstens eine Bubble, vier Sparkles und kein Hero-Halo.
- Twinkle bewegt nur `transform` und `opacity` über 2.4–3.6s; Bubble-Drift bleibt bei höchstens ±0.75rem über 12–18s.
- Die bestehende `prefers-reduced-motion: reduce`-Abschaltung in `index.css:213` bleibt bindend.
- Weiße PIN-/QR-Karten sowie Spielzustands-, Team- und Antwortfarben bleiben unverändert.

## Dialog-Muster

`packages/web/src/components/manager/DialogPanel.tsx` wird als einziges gemeinsames Dialog-Chrome erweitert. Vorgesehene Slots:

- optionales Kontexticon vor dem Titel, 20px groß;
- bestehender Titel und optionale einzeilige Unterzeile;
- bestehender X-Button mit mindestens 44×44px Zielgröße;
- Body;
- optionaler `footer: ReactNode`, dessen standardisierte Hülle dem Präzedenzfall in `ConfigKlassen.tsx:340` folgt: `mt-6 flex justify-end gap-2`.

Der Footer enthält bei bearbeitbaren und bestätigenden Dialogen immer:

1. sekundäre Aktion `Abbrechen`;
2. primäre, handlungsspezifische Aktion wie `Optionen übernehmen`, `Speichern`, `Erstellen` oder `Entfernen`.

`DialogPanel` bleibt präsentational. Caller besitzen Draft-, Commit- und Rollback-Logik. X, Escape, Overlay und `Abbrechen` haben identische Abbruchsemantik und verwerfen unbestätigte Änderungen. Dadurch gibt es keinen scheinbaren Abbrechen-Button, der bereits gebundene Werte stehen lässt.

Body-Zeilen können `LabelRow.tsx` um ein optionales `icon?: LucideIcon` ergänzen. Icons sind 16px groß, semantisch und zurückhaltend. Sterne und Brand-Sparkles sind in Formularzeilen verboten. Zwei oder drei kurze, gegenseitig ausschließende Optionen dürfen als zugängliche Radiogroup erscheinen; längere oder dynamische Listen bleiben native Selects.

Beim Öffnen erhält das erste interaktive Formularfeld Fokus, nicht der X-Button. Radix-Fokustrapping bleibt aktiv. Alle Caller setzen `contentId`, damit die bestehende `onCloseAutoFocus`-Logik in `DialogPanel.tsx:45` den Fokus an `#${contentId}-trigger` zurückgibt.

Für `ConfigSelectQuizz.tsx` gilt konkret:

- Das Label um Zeile 463 wechselt von `t("manager:gameMode.speedMode")` zu `t("manager:gameMode.scoringTitle")`.
- Die Option `<option value="speed">` behält `manager:gameMode.speedMode`.
- Es wird kein neuer i18n-Key benötigt.
- Beim Öffnen werden die sechs aktuellen Optionswerte in einen Dialog-Draft kopiert.
- `Abbrechen` verwirft den Draft.
- `Optionen übernehmen` schreibt den Draft in den bestehenden lokalen Konfigurationsstate und schließt den Dialog.
- Eine Unterzeile erklärt: „Einstellungen werden beim Klick auf ‚Spiel starten‘ aktiv.“
- Die eigentliche Übernahme in `selectedModes.scoringMode` bleibt beim externen Spielstart; es wird kein Server-Auto-Save behauptet.

## Navigation

Die Desktop-Sidebar in `ConsoleShell.tsx` wird durch eine horizontale Top-Navigation ersetzt. Datenquelle bleiben `NAV_GROUPS` und die bestehenden Tabdefinitionen.

Sichtbare Hauptnavigation:

1. Spielen
2. Laufende Spiele
3. Ergebnisse
4. Achievements
5. Katalog
6. Medien
7. Vorschläge

Dies entspricht vollständig `operations` sowie `content` ohne `quiz`. Eine neue parallele Navigationstaxonomie ist nicht zulässig.

Im rechten Utility-Cluster erscheint ein einzelner Settings-Button mit zugänglichem Namen `Verwaltung`. Er öffnet ein Radix-Menü mit echten Navigationslinks:

- **Inhalte:** Quiz
- **Schule:** Klassen, Schülerverwaltung, Fächer
- **System:** Design

Ist eines dieser fünf Ziele aktiv, erhält der Verwaltungsbutton denselben aktiven Zustand wie ein Top-Nav-Ziel. Der Button braucht `aria-label`, Tooltip, sichtbaren Fokuszustand und vollständige Tastaturbedienung.

Der bestehende Mobile-Drawer bleibt erhalten und zeigt weiterhin die vollständigen `NAV_GROUPS`. Es entsteht keine zweite mobile Sondernavigation.

`gamemode`, `ai`, `users` und `dev` sind nicht Teil der fünf vom Owner benannten Ziele. Ihre künftige Desktop-Platzierung bleibt eine offene Scope-Entscheidung. Vor Entfernung der Sidebar muss ein Reachability-Gate bestätigen, dass keine dieser vier Routen unbeabsichtigt unerreichbar wird; andernfalls darf der Sidebar-Umbau nicht ausgeliefert werden.

Stärkstes Gegenargument gegen das Verwaltungsmenü ist die geringere Auffindbarkeit von Quiz-Autoring. Nach Einführung sind Nutzungshäufigkeit und Navigationsabbrüche zu prüfen. Häufige Nutzung wäre Grund für eine spätere, separate Hochstufung, nicht für einen achten Top-Tab in dieser Welle.

## Verbotsliste

- Keine Änderung an `--color-primary`, `--color-accent`, `--answer-*`, `--game-fg`, `--tier-*`, `--color-field-cream` oder anderen gefrorenen Tokens.
- Keine neuen Brand-Werte außerhalb von `--brand-star-*`.
- Keine Hex-Literale, Inline-Farbwerte oder ungemappten Arbitrary-Classes in Komponenten.
- Kein Gelb, Gold, Iris-Lila, Bubble-Cyan, Coral oder Pink als Fließtext auf Cream.
- Keine Gleichsetzung von `--brand-star-iris` und `--color-primary`.
- Keine großen Iris- und Primär-Lila-Flächen direkt nebeneinander.
- Keine Blur-Blobs oder Lucide-Akademieicons auf Login-, Spieler-Lobby- oder Presenter-Lobby-Brand-Backdrops.
- Keine vollgesättigte gelbe Hintergrundfläche; Gelb bleibt Logo-, Halo- und Sparklefarbe.
- Keine Vollmarke unter 120px Renderhöhe.
- Keine Augenvariante unter 48px.
- Keine Halo-/Doppel-Outline unter 35px.
- Keine Sticker-Outline in Tabs, Formularfeldern, Tabellen, Standardbuttons oder Dialograhmen.
- Keine Brand-Sterne in Selects, Tabellen, Listenzeilen oder Dialog-Body.
- Keine neue Top-Level-Sidebar oder zweite unabhängige Nav-Datenquelle.
- Kein `Abbrechen`, das Änderungen stehen lässt.
- Kein behauptetes Auto-Save ohne echte Serverpersistenz.
- Keine zusätzliche PWA-Maskable-Polsterung um das bereits sichere Maskottchen.
- Keine Veränderung bestehender Spielzustands-, Antwort-, Team- oder Tierfarben.

## Cleanup-Vorbedingung

Vor Umsetzung der neuen Marke müssen drei alte, gleichzeitig verwendete Markengenerationen entfernt oder ersetzt werden:

1. `packages/web/public/favicon.svg`, `icon.svg` und `razzoozle-mark.svg`: byte-identische violette Z-Icons.
2. `packages/web/src/assets/logo.svg` und `packages/web/public/razzoozle-logo.svg`: zwei unterschiedliche alte violette Wortmarken.
3. `favicon-64.png`, `apple-touch-icon.png`, `pwa-192.png`, `pwa-512.png`, `pwa-maskable-512.png` und `og-image.webp`: rosa-violette Blitzmarke auf Cream.

Zusätzlich referenziert `packages/web/index.html:5-9` vier Icon-Pfade, darunter zwei inhaltlich identische SVGs. Vor UI-Migration braucht es einen kanonischen Ersatzvektor, daraus reproduzierbar erzeugte Silhouette-, Maskottchen-, PWA-, Apple-Touch- und OG-Assets sowie eine konsolidierte Icon-Linkliste. Kein Rebrand-Schritt darf ausgeliefert werden, solange ein Fallback noch eine alte Z-, Wortmarken- oder Blitzgeneration anzeigen kann.

---

## Owner-Entscheide (2026-08-04, interaktiv)

1. **Manager-Nav:** 7 Tages-Tabs exakt wie Mockup + „Verwaltung"-Menü
   (Zahnrad) im rechten Utility-Cluster mit Sektionen Inhalte→Quiz,
   Schule→Klassen/Schülerverwaltung/Fächer, System→Design. Sidebar entfällt,
   ActionFooter bleibt. (Empfehlung des GPT-Richters, angenommen.)
2. **Dialog-Commit:** Draft-Semantik — Änderungen leben im Dialog,
   „Übernehmen" schreibt, ×/Esc/Overlay/„Abbrechen" verwerfen wirklich.
   ConfigKlassen-Footer ist der Präzedenzfall. Migration beginnt beim
   Spieloptionen-Dialog inkl. Label-als-Wert-Bugfix. (Empfehlung angenommen;
   Fables leichtere Auto-Save-Variante abgelehnt.)
