# Third-Party Licenses

## Microsoft Fluent Emoji

- Source: https://github.com/microsoft/fluentui-emoji
- Pinned commit: `62ecdc0d7ca5c6df32148c169556bc8d3782fca4`
- Copyright: Microsoft Corporation
- License: MIT
- Used: six pinned color SVG sources are retained under
  `src/assets/experiences/flower-battle/source/external/fluent-emoji/` and
  reproducibly transformed into 14 Flower Battle plant-stage SVGs.
- Provenance manifest:
  `src/assets/experiences/flower-battle/source/external/fluent-emoji/flower-assets-source-manifest.json`
- Full license text:
  `src/assets/experiences/flower-battle/source/external/fluent-emoji/third-party-licenses/Microsoft-Fluent-Emoji-MIT.txt`

## Material Symbols / Material Design Icons

- Source: https://github.com/google/material-design-icons
- License: Apache License 2.0
- Used: selected icon path data vendored into
  src/features/game/achievements/iconRegistry.ts for achievement badges.
- Full license text: https://www.apache.org/licenses/LICENSE-2.0

## Natural Earth

- Source: https://www.naturalearthdata.com/, version 5.1.2, countries and land
  boundaries at 1:50m
  (https://github.com/nvkelso/natural-earth-vector/tree/v5.1.2/geojson)
- License: Public Domain
- Used: bundled image asset /media/europe-natural-earth.webp, the blank map of
  Europe in the quiz template `config/templates/tpl-geografie-pinpoint.json`
- Modifications: projected, cropped, recolored and drawn without labels or
  disputed boundaries by `scripts/build-europe-map.py`
- License text: https://www.naturalearthdata.com/about/terms-of-use/

## Flower Battle Sound Effects

### Fertilizer Granule SFX

- Source: https://freesound.org/people/Godowan/sounds/235278/
- Creator: Godowan
- License: CC0 (Public Domain)
- Used: bundled audio asset /sounds/flowerFertilizer.mp3
- Modifications: trimmed, normalized to <100 KB MP3
- License text: https://creativecommons.org/publicdomain/zero/1.0/

### Sunbeam / Growth Magic SFX

- Source: https://freesound.org/people/qubodup/sounds/817466/
- Creator: qubodup
- License: CC0 (Public Domain)
- Used: bundled audio asset /sounds/flowerSunbeam.mp3
- Modifications: trimmed, normalized to <100 KB MP3
- License text: https://creativecommons.org/publicdomain/zero/1.0/

### Acid Rain Effect SFX

- Source: https://freesound.org/people/FOSSarts/sounds/789160/
- Creator: FOSSarts
- License: CC0 (Public Domain)
- Used: bundled audio asset /sounds/flowerAcidRain.mp3
- Modifications: trimmed, normalized to <100 KB MP3
- License text: https://creativecommons.org/publicdomain/zero/1.0/
