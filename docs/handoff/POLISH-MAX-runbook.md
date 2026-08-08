# POLISH-MAX Runbook — der Politur-Lauf, Schritt für Schritt

**Für:** grok-build (Vorarbeiter) · **Stand:** 2026-08-08 · Ergänzt
`grok-goals-5.md` (Dimensionen D1–D5) und `grok-campaign.md` §3.
Jede Politur-Session ist derselbe Fünf-Phasen-Zyklus:
**SHOT → KRITIK → SCHNITT → FIX → RE-CHECK.** Drei Sessions (P1, P2, P3),
danach der Charakter-Durchgang P-CHAR. Keine Phase wird übersprungen, keine
zwei Phasen verschmolzen — die Trennung von Kritik und Fix ist Absicht
(wer fixt, urteilt milder).

---

## 0. Vorbereitung (einmal pro Session)

```bash
cd /nvmetank1/projects/Razzoozle/source
git worktree add .claude/worktrees/polish-p<n> main -b polish/p<n>-artifacts
```
Der Worktree nimmt NUR Artefakte auf (Screenshots, Findings-Dokumente) —
Code-Fixes laufen als eigene WPs in eigenen Worktrees. Playwright liegt
ausschliesslich in `.ds-sync/` — Serien-Aufnahmen von dort ausführen (R14).
Ports: P1 = 5384–5386, P2 = 5387, P3 = 5388, P-CHAR = 5389.

**Dev-Server je Szene** (nacheinander, nie zwei auf einem Port):
```bash
cd packages/web && CI=true ./node_modules/.bin/vite --port <PORT> --strictPort &
# danach IMMER: ss -lptn "sport = :<PORT>" → kill <PID>   (nie pkill)
```

---

## 1. Phase SHOT — 12 Bilder + 3 Montagen

Vier Momente × drei Szenen. Die URLs (verifiziert):

| Szene | Basis-URL | M1/M2 (normal) | M3/M4 (Finale) |
|---|---|---|---|
| Blüten-Battle | `garden-preview.html` | `?teams=4` | `?teams=4&phase=game_complete` |
| Pyramide | `pyramid-preview.html` | `?teams=4&steps=9` | `?teams=4&steps=9&phase=game_complete` |
| Tiefsee | `deep-sea-preview.html` | `?players=30` | `?players=30&phase=game_complete` |

**Bekannte Falle (P0, evtl. schon gefixt — prüfen):** garden-preview zeigt
den Sieg mit Sämlingen → unsichtbar. Ist `p0-flbprev-1` noch nicht gemerged,
zuerst diesen Fix ernten, sonst ist das Garden-M3-Bild wertlos.

**Aufnahme** (aus `.ds-sync/`, Serie wegen R14 — die Flanke feuert ~400 ms
nach Load und ist auf Einzelbildern fast nie drauf):
```bash
cd .ds-sync && cp ../scripts/shot-series.mjs .
# M1 = 300ms, M2 = 5300ms (Bewegungs-Differenz zu M1):
node shot-series.mjs "<basis-url mit normal-params>" /tmp/p<n>-<szene>-norm "300,5300"
# M3-Serie + M4 (Flanke 420-1600, Ruhe 2200):
node shot-series.mjs "<basis-url mit finale-params>" /tmp/p<n>-<szene>-fin "420,700,1100,1600,2200"
```
Ablage (git add -f, der Ordner ist ignoriert):
`docs/screenshots/sheet/p<n>-<szene>-m1.png` … `-m4.png` — als m3 das
AUSSAGEKRÄFTIGSTE Bild der Serie wählen (das mit sichtbarem Sieg-Moment)
und die volle Serie zusätzlich als `-m3-serie-<ms>.png` ablegen.

**M2-Pflichtprüfung** (Bewegung belegen, nicht behaupten):
```bash
python3 -c "
from PIL import Image, ImageChops
import numpy as np
a=Image.open('m1.png').convert('RGB'); b=Image.open('m2.png').convert('RGB')
print('diff-sum:', np.asarray(ImageChops.difference(a,b)).sum())"
```
diff-sum ≈ 0 → die Szene ist tot → das IST ein KRITISCH-Finding.

**Montage je Szene** (4×1, PIL ist auf dem Host):
```bash
python3 -c "
from PIL import Image
imgs=[Image.open(f'docs/screenshots/sheet/p<n>-<szene>-m{i}.png') for i in [1,2,3,4]]
w,h=imgs[0].size; out=Image.new('RGB',(w*4,h))
[out.paste(im,(i*w,0)) for i,im in enumerate(imgs)]
out.save('docs/screenshots/sheet/p<n>-<szene>-montage.png')"
```

**Konsolen-Protokoll:** shot-series meldet `console clean` oder listet
Fehler — verbatim ins Session-Protokoll. Bekannt-harmlos: favicon-404,
`navigator.vibrate`-Blocked-Warnung.

---

## 2. Phase KRITIK — agy, fünf Dimensionen, harte Mindestzahlen

Ein agy-Lauf pro Szene (nicht einer für alle drei — Kontexttiefe schlägt
Batching):

```bash
agy -p --dangerously-skip-permissions --effort high \
  "$(cat <<'PROMPT'
Read-only Kritik-Durchgang POLISH-MAX P<n>, Szene <szene>.
Lies zuerst: docs/design/scene-quality-direction.md §2 (elf Prinzipien),
docs/handoff/grok-goals-5.md (Dimensionen D1-D5, Stil-Referenzen).
Bilder: docs/screenshots/sheet/p<n>-<szene>-m1..m4.png + -montage.png
(+ die m3-Serie). Referenz-Szene ist Blüten-Battle — miss an ihr, nicht an
einem abstrakten Ideal. Wird Blüten-Battle selbst kritisiert: miss am
AAA-Indie-Anspruch des Owners.

Prüfe ALLE fünf Dimensionen und beantworte je Dimension die Leitfragen:
D1 CHARAKTER: Lesen die Figuren auf Ist-Grösse als das, was sie sind
   (Kletterer als MAYA — Kopfschmuck/Gold/Schurz erkennbar? Fische als
   Fische? Pflanzen mit Persönlichkeit)? Silhouette vor Detail. Für jede
   Figurenart einen Crop benennen (Koordinaten im Bild).
D2 PARTIKEL: Jeder sichtbare Effekt — Form plausibel (Funken = kurz,
   Blasen = rund)? Streckung/Verwischung? Dichte (Dauerfeuer vs. Akzent)?
   Klingt er ab (M4 sauber)? Präzedenz: orange Striche im Tiefsee-Finale.
D3 LEERLAUF: M1/M2 ohne Spielereignis — lebt die Szene (Diff-Sum-Wert
   einbeziehen)? Wo ist tote Fläche ohne Tiefe/Bewegung?
D4 ÜBERGÄNGE: Die m3-Serie durchgehen — kommt der Sieg-Moment sichtbar,
   baut er auf, klingt er ab, oder springt/demontiert etwas hart?
D5 KONSISTENZ: Gegen die beiden ANDEREN Szenen — Label-Stil, HUD-Ecke,
   Häkchen-Idiom, Effekt-Sprache, Konturstärke einheitlich?

FORMAT je Finding:
[P<n>-<szene>-<nr>] <SEVERITY: KRITISCH|WICHTIG|SCHÖN> <D1..D5>
  Bild: <datei + Bereich/Koordinaten>
  Befund: <ein Satz, was zu sehen ist>
  Soll: <ein Satz, was stattdessen zu sehen sein müsste>

MINDESTENS 5 Findings für diese Szene; "ist gut so" ist als Gesamturteil
unzulässig (Owner-Auftrag: Perfektion). Ehrlich einstufen — nicht alles ist
KRITISCH. KEINE Fixes vorschlagen, nur befunden.
Letzte Zeile: KRITIK: <szene> — K:<n> W:<n> S:<n>
PROMPT
)" > /tmp/agy-p<n>-<szene>.log 2>&1
```

Ergebnis konsolidieren als `docs/review/P<n>-findings.md` (die drei
agy-Ausgaben untereinander, unverändert — nicht glätten).

---

## 3. Phase SCHNITT — Findings → Mikro-WPs

Aus JEDEM KRITISCH- und WICHTIG-Finding wird genau EIN WP im
Handoff-§4-Format, abgelegt als `docs/handoff/P<n>-fixes.md`. SCHÖN-Findings
werden gesammelt ans Dokumentende geschrieben (P3 entscheidet, ob sie noch
drankommen). Schnitt-Regeln:
- 1 WP ≈ 1 Datei; zwei Findings in derselben Datei = EIN WP mit zwei
  Abnahme-Punkten (nie zwei Läufe auf eine Datei).
- Jedes WP zitiert sein Finding wörtlich (Traceability) und nennt das
  Vorher-Bild als Beweis-Referenz.
- Anker nachschlagen (R18) — der Schnitt darf agy-Vermutungen („vermutlich
  Z. …") nicht ungeprüft übernehmen. Unklare Ursache → erst ein
  Diagnose-Schritt im WP, dann der Fix.
- dependsOn gegen laufende Lanes und untereinander setzen.
Der Schnitt ist DEINE Arbeit (Vorarbeiter), nicht minimax'. Bei >10 WPs:
agy einen zweiten Blick auf die Schnitt-Liste geben lassen (Vollständigkeit
gegen die Findings, Kollisionen).

---

## 4. Phase FIX — die Welle

Nach dem Vorarbeiter-Takt (`START-grok.md` §A): file-disjunkt verteilen,
minimax-Bautrupps im Hintergrund, das komplexeste WP baust du. JEDES Fix-WP
endet mit der Sichtprüfung des Autors am eigenen Vorher-Bild: gleiche
Preview-URL, gleicher Moment, Nachher-Bild unter
`docs/screenshots/sheet/p<n>-<szene>-<wp-id>-after.png`. Ernte + agy-Review
wie im Takt (EIN Nachbesserungslauf, dann BLOCKED). Gemergte Fixes meldet
der Orchestrator zurück — erst wenn ALLE WPs der Welle gemerged oder
BLOCKED sind, beginnt RE-CHECK.

---

## 5. Phase RE-CHECK — beweisen, nicht behaupten

1. Phase SHOT komplett wiederholen (neue 12 Bilder, Suffix `-re`).
2. Vorher/Nachher-Montage je Szene (2×1: alte Montage oben, neue unten):
```bash
python3 -c "
from PIL import Image
a=Image.open('docs/screenshots/sheet/p<n>-<szene>-montage.png')
b=Image.open('docs/screenshots/sheet/p<n>-<szene>-montage-re.png')
out=Image.new('RGB',(a.width,a.height+b.height)); out.paste(a,(0,0)); out.paste(b,(0,a.height))
out.save('docs/screenshots/sheet/p<n>-<szene>-vorher-nachher.png')"
```
3. agy-Bestätigungslauf (ein Lauf, alle Szenen): jedes Finding aus
   `P<n>-findings.md` einzeln als BEHOBEN / OFFEN / VERSCHLECHTERT einstufen,
   mit Bildverweis. Letzte Zeile: `RECHECK: P<n> — behoben:<n> offen:<n>`.
4. **PASS-Kriterium der Session:** kein KRITISCH offen, offene WICHTIG
   wandern begründet in die nächste Session. VERSCHLECHTERT = sofortiges
   Rollback-Kandidat → dem Orchestrator melden, nicht selbst mergen/reverten.
5. Session-Report: `claude-wp-report save --wp-id polish-p<n> --text "…"`,
   letzte Zeile `WP-REPORT: DONE|BLOCKED — K:<n>→0 W:<n>→<m>`.

---

## 6. Die Sessions

- **P1** — Breite Aufnahme, alle fünf Dimensionen, Mindestzahl 5/Szene.
  Erwartung: die bekannten Befunde tauchen wieder auf (bioGlow falls
  ungemergt, Partikel-Striche falls ungemergt, FLB-Sieg-Sichtbarkeit) —
  sie zählen und werden über ihre bestehenden WPs referenziert, nicht
  doppelt geschnitten.
- **P2** — dependsOn: P1-RE-CHECK. Gleicher Zyklus. Zusätzlich: die
  Reduced-Motion-Varianten je Szene einmal schiessen (Playwright-Kontext
  `reducedMotion: 'reduce'` in einer Kopie von shot-series.mjs) und als
  eigene D-Prüfung: reduziert, nicht tot (Prinzip 9).
- **P3** — dependsOn: P2-RE-CHECK. Verschärfte Messlatte: **null KRITISCH
  UND null WICHTIG offen**, auch aus P1/P2 übernommene. SCHÖN-Reste aus
  allen Sessions sichten: was in <30 min geht, noch schneiden; Rest als
  dokumentierter Backlog ans Ende von P3-findings.
- **P-CHAR** — dependsOn: [mayafig-1 gemerged, besser auch mayafig-3].
  NUR Dimension D1, dafür vollständig: jede Figurenart jeder Szene in jeder
  Pose als ≥4×-Crop (Kletterer idle/climb/celebrate ×4 Teamfarben, Fische
  Sprite+prozedural, Pflanzen alle Wachstumsstufen + Sieger-Gesicht),
  gegen die Vecteezy-Stil-Referenzen aus goals-5. agy-Kritik, Schnitt,
  eine Fix-Welle, Re-Check. PASS: jede Figur liest auf Ist-Grösse als das,
  was sie darstellt.

---

## 7. Was der Orchestrator übernimmt (nicht deine Arbeit)

Merges + `claude-wp-verify` · mayafig-2-Beschaffung (grok-imagine) ·
Vecteezy-Downloads, falls eine Fix-Welle neue Kulissen-Assets braucht
(Rezept: `docs/handoff/vecteezy-recipe.md` — du DARFST damit suchen und
Kandidaten-RIDs vorschlagen, der Download-/Lizenz-Schritt läuft beim
Orchestrator) · LESSONS-Destillat nach jeder Session.
