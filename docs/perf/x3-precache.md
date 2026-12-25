# X3 Web precache and join payload

Measured in the X3 worktree on 2026-12-24 with Node.js 22.24.0 and Vite 8.1.3. The before build used integration commit `b1e83410744ea49aa3c421ad39225e4a55c8c567` with `--manifest` for measurement. The after build used the X3 patch on the same base.

| Metric | Before | After |
|---|---:|---:|
| Workbox reported entries | 442 | 200 |
| Workbox reported size | 13,381.59 KiB | 2,810.93 KiB |
| Unique precache URLs | 438 | 200 |
| Precache payload, raw | 13,703,183 B | 3,135,386 B |
| Join route JS, 187 files, raw | 2,610,098 B | 2,610,456 B |
| Join route JS, per-file gzip | 772,696 B | 772,780 B |
| DiceBear JS, all shipped styles and renderer, raw | 2,006,178 B | 184,386 B |
| DiceBear JS, per-file gzip | 668,962 B | 62,444 B |

Precache payload fell 77.1%. The payload totals sum unique URLs from the generated worker, including the PWA icons. Workbox reports icon entries supplied separately by the PWA plugin without their bytes and counted four duplicate URLs before X3.

The join measurement uses the JS reached through static imports of the HTML entry, join layout and join route. Language namespaces and avatar generation load separately. The existing eager console imports reachable from the app entry are included in the join measurement and precache. Eliminating those imports requires changes to the route code. Dedicated console and preview route chunks, Experience chunks and images, and DiceBear files load on demand.

Hashed assets use a same-origin cache of up to 96 entries. Public Experience items use a separate cache of up to 32 entries and revalidate on demand. Both expire after seven days. HTML remains network-first. The existing update guard is tested for both `SHOW_QUESTION` and `SELECT_ANSWER`.

## Reproduction

Run the web build with `--manifest` on the before revision and with the default X3 settings on the after revision. Run `rtk node scripts/bundle-budget.test.mjs --no-build` from the X3 worktree against each build. It measures the generated worker and enforces the 3,214.53 KiB raw precache limit. The before build failed that limit with 13,382.01 KiB. The X3 build passed with 3,061.90 KiB.

Sum each emitted JS file once when measuring the join route. Follow `imports` in `packages/web/dist/.vite/manifest.json` from `index.html`, `src/pages/(auth)/layout.tsx?tsr-split=component` and `src/pages/(auth)/index.tsx?tsr-split=component`. Gzip each file separately for the compressed comparison. This measures build output. Transfer timing on school Wi-Fi and device performance were not measured.

## S8 follow-up

Measured in the S8 worktree on 2026-12-25, using Node.js 22.24.0 and Vite 8.1.3. The before build is `5998301fe`. The after build uses the S8 changes on the same base.

| Metric | Before | After |
|---|---:|---:|
| Join HTML, JS and CSS files | 200 | 50 |
| Join HTML, JS and CSS, per-file gzip | 849,813 B | 517,380 B |
| Join including startup locale, English fallback, Latin font and linked icons, per-file gzip | 987,290 B | 615,836 B |
| Workbox reported entries | 210 | 87 |
| Workbox reported size | 2,955.81 KiB | 2,020.22 KiB |

The startup budget is 640 KiB gzip. It follows static imports from the HTML entry and the PIN route, then adds the largest supported startup locale with its English fallback and the shell assets. The language cost uses the namespaces loaded before rendering. Workbox reports the service worker's install separately.

Socket.IO has a dedicated chunk. The Pixi renderer and its canvas HUD load with the stage scenes. Both config guards share UI-free tab rules, and the quiz editor component lives outside the eagerly imported route definition. The persisted-theme fetch loads its validator when it receives a theme object. Manager, quiz, display and results translations load before their corresponding route renders.

The service worker precaches the shell, PIN and player routes, the Latin Rubik subset, and the namespaces needed for these routes in all six languages. The quiz namespace includes live answer labels. Console, editor and scene chunks, install icons and the other Rubik subsets use the existing bounded runtime asset cache. HTML navigation remains network-first.

Run the production web build through `slot.sh`, then run `rtk node scripts/bundle-budget.test.mjs --no-build` in the worktree. The budget test also inspects cache registration in the generated worker.
