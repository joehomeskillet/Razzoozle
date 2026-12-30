# Rehearsal: Going Back from 10.0 to 9.3.1

Release 10.0 brings **no new migration**. The ledger ends with 031 like in 9.3 and 9.3.1, so going back needs no down script. What changes is the design: 10.0 has new default colours, and the first save in the design editor writes them into `/config/theme/theme.json`. On 30 December 2026 this way there and back was run with both servers on one test installation. For the database, backup and restore the [rehearsal for 9.3](rollback-rehearsal-9.3.md) still applies.

## Environment

- 10.0: server and web client from commit `f7d526064`. 9.3.1: server from `8ad4862a5`, the last commit of that release that touches Rust, and the web client of the release branch
- The servers as debug builds without containers, one after the other on the same port, database and config folder
- A copy of a design stored by 9.3, with the default colours of that time and no own logo or sounds
- After each start marked "game" a real game ran in the browser: host, two players, waiting room and one question. The colours were read from the page, not from the file

## Steps

Every start ran `migrate` first (exit 0, 31 migrations) and had to answer 200 on `/readyz`.

| # | Step | `theme.json` | What the browser shows |
|---|------|--------------|------------------------|
| 1 | 10.0 on the design stored by 9.3, game | unchanged | The new colours. Old default colours are replaced while reading |
| 2 | Upload a sound in the editor | Only the path of this sound, written at once without "Save" | – |
| 3 | Start again from the stored design, change only the logo and save | The logo, **16 colours** and `designVersion: 2` | – |
| 4 | 9.3.1 on a file saved by 10.0, game | unchanged | It works, but as a **mixture**: new colours on buttons and timer, on the old cream page with its round shapes. Without an own logo also the old purple one |
| 5 | Save in the design editor of 9.3.1 | Only `designVersion` disappears | – |
| 6 | 10.0 on the file from step 5, game | unchanged | The same colours as in step 1 |
| 7 | Put the copy from before the update back, with the new logo, start 9.3.1, game | As before the update, plus the logo | The old colours and the new logo |
| 8 | 10.0 on the file from step 7, game | unchanged | The new colours and the new logo |
| 9 | Replace the sound from step 2 | The new path | The file of the replaced sound is **deleted at once** |

## Going back

1. **Before the update** keep the design. The [backup](../operations/migrations.md#backup-before-migration) of `/config` contains it too, as `theme/theme.json`.

   ```bash
   cp -a "${CONFIG_PATH:?CONFIG_PATH is not set}/theme/theme.json" theme-before-10.json
   ```

2. Stop 10.0 and follow [Going Back](../operations/migrations.md#going-back) up to the start of the old server. `check_ledger` must not print any differences.
3. Put the design back before 9.3.1 starts. If `theme.json` has no `designVersion`, nobody has saved a design in 10.0 and there is nothing to do. This block takes the old file and only the logo from the new one:

   ```bash
   (
     set -euo pipefail
     before=$PWD/theme-before-10.json
     cd "${CONFIG_PATH:?CONFIG_PATH is not set}/theme"
     cp -a theme.json theme-10.json
     jq -s '.[0] + {logo: .[1].logo}' "$before" theme-10.json > theme-merged.json
     cat theme-merged.json > theme.json
     rm theme-merged.json
   )
   ```

   `cat` keeps the owner and mode of `theme.json`, which the server must be able to write. Other values chosen in 10.0 come along in the same way, for example `{logo: .[1].logo, sounds: .[1].sounds}`. If a sound was replaced in 10.0, take `sounds` from the new file or bring the old sound file back from the backup.
4. Start 9.3.1, play a live game and reload every window that is still open.

Without step 3 nothing breaks. The installation only looks mixed until somebody chooses the colours again.

## Checked in the code only

- 9.3.1 ignores `designVersion`: its server hands unknown fields on, its web client drops them.
- Designs saved under a name, also those chosen for a quiz, are stored in the database and not in `theme.json`. The ones saved in 10.0 keep the new colours in 9.3.1.
- A replaced logo keeps its file while one of the last ten stored versions of the design names it.
- A design saved in 9.3.1 has no `designVersion`. If somebody chooses an old default colour there on purpose, the next update to 10.0 replaces it.

## Not rehearsed

- Containers and Compose, where `/config` is a volume. After copying `theme.json` into it, check its [owner](../operations/self-hosting.md#ownership-of-mounted-folders).
- `check_ledger` itself, backup and restore with 10.0, running games and open windows during the change, durations.
