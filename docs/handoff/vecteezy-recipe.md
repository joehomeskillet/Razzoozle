# Vecteezy-Rezept für die Lanes (verifiziert 2026-08-05/06, erneut 2026-08-08)

Für Asset-Beschaffung über die Vecteezy-API. Präzedenzfälle im Repo: FLB-Pilz
82087612, Tufts 74460057, Zaun 89281 (2026-08-05) · Deep-Sea-Fische 224207,
Haie 18977601 (2026-08-06) · Pyramiden-Backdrop (rsvg-convert-Weg).

**Credentials liegen auf dem Host, NIE ins Repo kopieren:**
`/root/.vecteezy-key` (Bearer-Key) · `/root/.vecteezy-account-id` (Account-ID).

## 1. Suche

```bash
KEY=$(cat /root/.vecteezy-key)
AID=$(cat /root/.vecteezy-account-id)
curl -s -H "Authorization: Bearer $KEY" \
  "https://api.vecteezy.com/v2/$AID/resources?term=<url-encodierter-suchbegriff>&content_type=vector&per_page=8&page=1"
```
Antwort: JSON mit `resources[]` (id, title). Mehrere Suchbegriffe probieren —
die Trefferqualität schwankt stark (Beleg 2026-08-08: „mayan tribal chief
headdress" lieferte nur Geometrie-Muster, „aztec warrior character" echte
Figuren).

## 2. Download (zweistufig — der häufigste Fehler steckt hier)

```bash
# Schritt 1: Download-URL holen — $AID ist PFLICHT-Pfadsegment!
curl -s -H "Authorization: Bearer $KEY" \
  "https://api.vecteezy.com/v2/$AID/resources/<RID>/download?file_type=zip"
# Antwort-JSON enthält "url" → Schritt 2:
curl -sfL -o <RID>.zip "<url-aus-schritt-1>"
```

**Fallen (alle schon passiert):**
- `$AID`-Pfadsegment weggelassen → Auth-Failure trotz gültigem Key
  (2026-08-06 im ds-assets-WP).
- **Rate-Limit:** ~1.2 s `sleep` zwischen Ressourcen, sonst 429.
- Einzelne Ressourcen sind API-unavailable (Präzedenz 51287681) →
  Alternativen suchen, Kandidatenliste dem Orchestrator/Owner geben.

## 3. Konvertierung (Vektor → einsatzfähiges Asset)

ZIP entpacken → meist EPS/SVG darin.
- EPS: `gs` (EPS→PDF) → `pdftocairo -svg` → SVG.
- SVG → PNG in Zielgrösse: `rsvg-convert -w <W> -h <H> input.svg > out.png`
  (so entstand der Pyramiden-Backdrop, 1920×1920 + Crop).
- Motiv-Crop + Pfad-Bereinigung von Hand (Vecteezy-Vektoren tragen oft
  Hintergrund-Rechtecke und Wasserzeichen-Reste).

## 4. Lizenz-Doku (PFLICHT vor Einbau)

Je Experience unter
`packages/web/src/assets/experiences/<exp>/source/LICENSE-SOURCES.md`
(Format-Vorlage: flower-battle). Pro Asset: RID, Titel, Download-Datum,
Verwendungszweck. Ein Asset ohne Lizenz-Eintrag wird nicht gemerged.

## 5. Wann Vecteezy — und wann nicht

- **Gut für:** Kulissen-Motive, Deko-Objekte, Einzelmotive, die gross
  eingesetzt werden (Backdrops, Pflanzen, Zäune).
- **Schlecht für:** kleine Figuren-Sprites mit Posen. Beleg: die 768px-Maya-
  Sheets scheiterten bei 44px Bildhöhe (ClimberView.ts-Kopfkommentar), und
  die Suche 2026-08-08 fand keine 44px-tauglichen Pose-Sets. Für so etwas:
  gezeichnete Vektorformen im Szenen-Idiom (Weg A) oder Generierung durch den
  Orchestrator (grok-imagine/image-zturbo — NICHT Lane-Aufgabe).

API-Doku: vecteezy.com/api-docs (Swagger: /api-docs/api/v2/swagger.json).
