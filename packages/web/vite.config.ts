import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "url"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { defineConfig, type Manifest } from "vite"
import { VitePWA } from "vite-plugin-pwa"
import { brandAssets, figure } from "../../design.tokens.json"
import { version } from "../../package.json"
import { FigureScene } from "./src/components/FigureScene"
import { contrastingText, hexToRgb } from "./src/features/manager/components/console/contrast"
import de from "./src/locales/de/common.json"
import en from "./src/locales/en/common.json"
import es from "./src/locales/es/common.json"
import fr from "./src/locales/fr/common.json"
import it from "./src/locales/it/common.json"
import zh from "./src/locales/zh/common.json"

const CORE_ROUTES = new Set([
  "src/pages/(auth)/layout.tsx",
  "src/pages/(auth)/index.tsx",
  "src/pages/party/$gameId.tsx",
  "src/pages/party/manager/$gameId.tsx",
  "src/pages/display/play.tsx",
  "src/pages/satellite/$gameId.tsx",
  "src/pages/quizz/$id/solo.tsx",
  "src/pages/quizz/$id/practice.tsx",
  "src/pages/quizz/$id/assignment.$assignmentId.tsx",
])
const noGfmAutolink = fileURLToPath(
  new URL("./src/utils/noGfmAutolink.ts", import.meta.url),
)
// The service worker fetches the deferred game and error locales on demand.
const PRECACHE_LOCALE = /^src\/locales\/[^/]+\/(?:common|experience_hud|join|quizz|submit)\.json$/u
const QR_RENDERER = /\/qr-code-styling\//u
const SHELL_FONT = /^assets\/rubik-latin-wght-[^/]+\.woff2$/u
const commonLocales = { de, en, es, fr, it, zh }
const offlineCopy = Object.fromEntries(
  Object.entries(commonLocales).map(([locale, copy]) => [locale, copy.offlinePage]),
)
const bootCopy = { es: es.bootFailure, fr: fr.bootFailure, it: it.bootFailure, zh: zh.bootFailure }
const htmlShellOptions = {
  cacheName: "html-shell",
  precacheFallback: { fallbackURL: "/offline.html" },
  networkTimeoutSeconds: 3,
  expiration: { maxEntries: 16 },
  cacheableResponse: { statuses: [0, 200] },
}
const inlineJson = (value: object) => JSON.stringify(value).replaceAll("<", "\\u003c")
const htmlText = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
const brandTheme = brandAssets.theme.$value
const offlineHtml = readFileSync(new URL("./public/offline.html", import.meta.url), "utf8")
  .replace("<!-- OFFLINE_LOGO -->", readFileSync(new URL("./src/assets/logo.svg", import.meta.url), "utf8"))
  .replace("<!-- OFFLINE_FIGURES -->", () => renderToStaticMarkup(createElement(FigureScene, { figures: "duo" })))
  .replace("/* OFFLINE_TOKENS */", `
    --raz: ${figure.raz.$value};
    --zoo: ${figure.zoo.$value};
    --figure-cream: ${figure.cream.$value};
    --figure-gold: ${figure.gold.$value};
    --figure-line: ${figure.line.$value};
    --color-field-ink: ${brandAssets.ink.$value};
    --color-primary: ${brandTheme};
    --primary-contrast-text: ${contrastingText(hexToRgb(brandTheme)!)};`)
  .replace("/* OFFLINE_COPY */ {}", () => inlineJson(offlineCopy))
let manifestPath: string

function coreAssets(manifest: Manifest) {
  const files = new Set<string>()
  function addStaticImports(key: string) {
    const chunk = manifest[key]
    if (files.has(chunk.file)) return
    files.add(chunk.file)
    chunk.css?.forEach((file) => files.add(file))
    chunk.imports?.forEach(addStaticImports)
  }

  addStaticImports("index.html")
  for (const key of Object.keys(manifest)) {
    if (CORE_ROUTES.has(key.split("?")[0]) || PRECACHE_LOCALE.test(key) || QR_RENDERER.test(key)) {
      addStaticImports(key)
    }
  }
  manifest["index.html"].assets?.filter((file) => SHELL_FONT.test(file))
    .forEach((file) => files.add(file))
  return files
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __JOIN_RETRY_COPY__: JSON.stringify(Object.fromEntries(
      Object.entries(commonLocales).map(([lang, copy]) => [lang, copy.offlinePage.retry]),
    )),
  },
  plugins: [
    tanstackRouter({
      target: "react",
      routeToken: "layout",
      routesDirectory: "./src/pages",
      generatedRouteTree: "./src/route.gen.ts",
      autoCodeSplitting: true,
    }),
    react(),
    tailwindcss(),
    {
      name: "brand-shell",
      transformIndexHtml(html) {
        return html
          .replace("__BRAND_THEME__", () => brandTheme)
          .replace("<!-- BOOT_DE -->", () => htmlText(de.bootFailure))
          .replace("<!-- BOOT_EN -->", () => htmlText(en.bootFailure))
          .replace("/* BOOT_COPY */ {}", () => inlineJson(bootCopy))
      },
    },
    {
      name: "katex-woff2-only",
      apply: "build",
      enforce: "pre",
      transform(code, id) {
        if (!id.endsWith("/katex/dist/katex.css")) return
        return code.replace(/(format\("woff2"\))[^;]+/gu, "$1")
      },
    },
    {
      name: "prepare-precache-assets",
      apply: "build",
      configResolved({ root, build }) {
        const manifest =
          typeof build.manifest === "string" ? build.manifest : ".vite/manifest.json"
        manifestPath = resolve(root, build.outDir, manifest)
      },
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "offline.html", source: offlineHtml })
      },
      writeBundle(_, bundle) {
        const html = bundle["index.html"]
        if (html?.type !== "asset") throw new Error("Missing HTML shell for the service worker")
        // A new worker must never serve HTML referencing the previous build's scripts.
        htmlShellOptions.cacheName = `html-shell-${createHash("sha256").update(html.source).digest("hex")}`
      },
    },
    {
      name: "list-game-files",
      apply: "build",
      transformIndexHtml: {
        order: "post",
        handler(_html, { bundle = {}, path }) {
          if (path === "/rich-text-probe.html") return
          const staticFiles = (...modules: string[]) => {
            const files = new Set<string>()
            const add = (file: string) => {
              const chunk = bundle[file]
              if (files.has(file) || chunk?.type !== "chunk") return
              files.add(file)
              chunk.viteMetadata?.importedCss.forEach((css) => files.add(css))
              chunk.imports.forEach(add)
            }
            for (const chunk of Object.values(bundle)) {
              if (chunk.type !== "chunk") continue
              const module = chunk.facadeModuleId?.split("?")[0]
              if (modules.some((name) => module?.endsWith(name))) add(chunk.fileName)
            }
            return files
          }
          const loaded = staticFiles(
            "/index.html",
            "/src/pages/(auth)/layout.tsx",
            "/src/pages/(auth)/index.tsx",
          )
          const files = [...staticFiles("/src/pages/party/$gameId.tsx")]
            .filter((file) => !loaded.has(file))
            .map((file) => `/${file}`)
          const font = Object.keys(bundle).find((file) => SHELL_FONT.test(file))
          // The name step fetches these files, see src/pages/(auth)/index.tsx.
          return [
            ...(font ? [{
              tag: "link",
              attrs: { rel: "preload", as: "font", type: "font/woff2", href: `/${font}`, crossorigin: true },
              injectTo: "head-prepend" as const,
            }] : []),
            {
              tag: "script",
              attrs: { type: "application/json", id: "game-files" },
              children: JSON.stringify(files),
              injectTo: "body",
            },
          ]
        },
      },
    },
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: false, // manual register via virtual:pwa-register in main.tsx
      includeAssets: ["offline.html"],
      includeManifestIcons: false,
      manifest: {
        name: "Razzoozle Quiz",
        short_name: "Razzoozle",
        description: "Live quiz",
        theme_color: brandTheme,
        background_color: brandAssets.splash.$value,
        display: "standalone",
        orientation: "portrait",
        start_url: "/",
        scope: "/",
        // Existing installs cache unversioned icons first for up to seven days.
        icons: [
          { src: "/pwa-192.png?v=razzoo", sizes: "192x192", type: "image/png" },
          { src: "/pwa-512.png?v=razzoo", sizes: "512x512", type: "image/png" },
          {
            src: "/pwa-maskable-512.png?v=razzoo",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        navigationPreload: true,
        // Hash the emitted page so changes to its translations or tokens refresh the cache.
        additionalManifestEntries: [{
          url: "offline.html",
          revision: createHash("sha256").update(offlineHtml).digest("hex"),
        }],
        // Precache the hashed (immutable) assets, but NOT index.html: serve the
        // HTML shell NetworkFirst so a deploy is picked up on the next reload
        // (no double-reload). This app needs the websocket to function, so an
        // online-first shell is the right tradeoff (offline play is impossible
        // anyway); the runtime cache still covers a brief static-side blip.
        globPatterns: ["assets/**/*.{js,css,woff2,woff}"],
        manifestTransforms: [
          (entries) => {
            const core = coreAssets(
              JSON.parse(readFileSync(manifestPath, "utf8")),
            )
            return {
              manifest: entries.filter(({ url }) => core.has(url)),
            }
          },
        ],
        // vite-plugin-pwa defaults navigateFallback to "index.html", which would
        // auto-register a cache-first NavigationRoute *before* (and thus shadow)
        // our NetworkFirst navigate route below. Null it out so the only handler
        // for navigations is the NetworkFirst route — that's the whole point.
        navigateFallback: null,
        runtimeCaching: [
          {
            // request.mode === "navigate" matches only top-level page loads — it
            // never matches /ws (websocket), socket.io XHR, /theme, or asset fetches.
            urlPattern: ({ request }) => request.mode === "navigate",
            handler: "NetworkFirst",
            options: htmlShellOptions,
          },
          {
            urlPattern: /\/sounds\/.*\.mp3$/,
            handler: "CacheFirst",
            options: { cacheName: "sounds", expiration: { maxEntries: 20 } },
          },
          {
            // Raz and Zoo, their gestures included. Before web-assets, where they
            // would push out the scripts of the app.
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && url.pathname.startsWith("/assets/rz-"),
            handler: "CacheFirst",
            options: {
              cacheName: "characters",
              expiration: { maxEntries: 200, maxAgeSeconds: 7 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && (url.pathname.startsWith("/assets/") ||
                /^\/(?:icon\.svg|favicon-64\.png|apple-touch-icon\.png|pwa-(?:192|512|maskable-512)\.png)$/u.test(url.pathname)),
            handler: "CacheFirst",
            options: {
              cacheName: "web-assets",
              expiration: { maxEntries: 96, maxAgeSeconds: 7 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && url.pathname.startsWith("/items/"),
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "experience-items",
              expiration: { maxEntries: 32, maxAgeSeconds: 7 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 3000000,
      },
      devOptions: { enabled: false },
    }),
    {
      // Tailwind composes rings, filters, touch-action and tabular numbers from
      // registered properties with an empty fallback. Chrome 100 drops the whole
      // declaration without the space that the minifier takes out.
      name: "keep-empty-var-fallback",
      apply: "build",
      generateBundle: {
        order: "post",
        handler(_options, bundle) {
          for (const file of Object.values(bundle)) {
            if (file.type !== "asset" || !file.fileName.endsWith(".css")) continue
            file.source = String(file.source).replace(/(var\(--[\w-]+,)\)/gu, "$1 )")
          }
        },
      },
    },
    {
      name: "record-join-vendors",
      apply: "build",
      generateBundle(_options, bundle) {
        // The file name alone cannot tell whether Rolldown absorbed a vendor
        // module into a shared chunk. Record packages from the rendered modules.
        const packagePattern = /\/node_modules\/(pixi\.js|zod|katex|@hello-pangea\/dnd)\//u
        const presenterPattern = /\/components\/(?:GameWrapper\/GameWrapper|states\/(?:Answers|Leaderboard|Podium|Responses|Result|Room|RoundRecap))\.tsx$/u
        const packages: Record<string, string[]> = {}
        const presenterFiles = new Set<string>()
        const pyramidItemFiles = new Set<string>()
        const soloStoreFiles = new Set<string>()
        const chunkOf = new Map<string, string>()
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== "chunk") continue
          const names = new Set<string>()
          for (const [id, { renderedLength }] of Object.entries(chunk.modules)) {
            chunkOf.set(id, chunk.fileName)
            if (renderedLength === 0) continue
            const name = packagePattern.exec(id)?.[1]
            if (name) names.add(name)
            if (presenterPattern.test(id)) presenterFiles.add(chunk.fileName)
            if (id.endsWith("/items/PyramidItemButtons.tsx")) pyramidItemFiles.add(chunk.fileName)
            if (id.endsWith("/features/game/stores/solo.ts")) soloStoreFiles.add(chunk.fileName)
          }
          if (names.size) packages[chunk.fileName] = [...names].sort()
        }

        // The modules of one chunk that statically import from another chunk, or a
        // recorded package from the same chunk, so that the bundle budget can name
        // the import to change.
        const importers: Record<string, Record<string, string[]>> = {}
        const importedModules = (id: string, seen = new Set<string>()): string[] =>
          (this.getModuleInfo(id)?.importedIds ?? []).flatMap((imported) => {
            if (seen.has(imported)) return []
            seen.add(imported)
            // A barrel file without code of its own is in no chunk.
            return chunkOf.has(imported) ? [imported] : importedModules(imported, seen)
          })
        const root = fileURLToPath(new URL("../../", import.meta.url))
        for (const [id, file] of chunkOf) {
          const targets = new Set(importedModules(id).map((imported) => {
            const target = chunkOf.get(imported)
            return target === file ? packagePattern.exec(imported)?.[1] : target
          }))
          for (const target of targets) {
            if (!target || target === packagePattern.exec(id)?.[1]) continue
            const modules = ((importers[file] ??= {})[target] ??= [])
            modules.push(id.replace(root, "").replace(/^.*\/node_modules\//u, "node_modules/"))
          }
        }
        this.emitFile({
          type: "asset",
          fileName: ".vite/join-vendors.json",
          source: JSON.stringify({ packages, importers, presenterFiles: [...presenterFiles].sort(), soloStoreFiles: [...soloStoreFiles], pyramidItemFiles: [...pyramidItemFiles] }),
        })
      },
    },
  ],
  resolve: {
    alias: {
      "@razzoozle/web": fileURLToPath(new URL("./src", import.meta.url)),
      "@razzoozle/common": fileURLToPath(
        new URL("../common/src", import.meta.url),
      ),
      "mdast-util-gfm-autolink-literal": noGfmAutolink,
      "micromark-extension-gfm-autolink-literal": noGfmAutolink,
    },
  },
  server: {
    port: 3000,
    host: "0.0.0.0",
    proxy: {
      "/_rust": {
        target: "http://localhost:3020",
        ws: true,
        rewrite: (path) => path.replace(/^\/_rust/, ""),
      },
      "/socket.io": {
        target: "http://localhost:3020",
        ws: true,
      },
      "/api": {
        target: "http://localhost:3020",
      },
    },
  },
  preview: {
    port: 3000,
    host: "0.0.0.0",
  },
  build: {
    // Oldest supported phones. Vite's default starts at Safari 16.4 and lets
    // class static blocks through, a syntax error on iOS 16.0-16.3.
    target: ["chrome100", "ios16.0"],
    manifest: true,
    assetsInlineLimit(file) {
      if (/\/KaTeX_[^/]+\.woff2$/u.test(file)) return false
      // Many small drawings of which a view shows one or two.
      if (/\/assets\/rz\/(?:avatar|cover|crest|power|recap|team|trophy|world|zeichen)\//u.test(file)) return false
    },
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: process.env.RAZZOOZLE_RICH_TEXT_PROBE === "1"
        ? ["index.html", "rich-text-probe.html"]
        : undefined,
      output: {
        chunkFileNames(chunk) {
          const style = /\/@dicebear\/([^/]+)\/lib\/index\.js$/u.exec(
            chunk.facadeModuleId ?? "",
          )
          if (style) return `assets/dicebear-${style[1]}-[hash].js`
          if (
            chunk.moduleIds.length > 0 &&
            chunk.moduleIds.every((id) => id.includes("/@dicebear/core/"))
          ) {
            return "assets/dicebear-shared-[hash].js"
          }
          return "assets/[name]-[hash].js"
        },
        strictExecutionOrder: true,
        codeSplitting: {
          groups: [
            // Claim the transport and renderer before shared groups absorb
            // their transitive dependencies into eagerly loaded chunks.
            {
              name: "vendor-socket",
              test: /\/(?:socket\.io-client|socket\.io-parser|engine\.io-client|engine\.io-parser|@socket\.io\/component-emitter)\//u,
              priority: 1,
              includeDependenciesRecursively: false,
            },
            {
              name: "experience-pixi",
              test: /\/(?:pixi\.js\/|experiences\/_core\/(?:presenter-hud|display-text)\.ts$)/u,
              priority: 1,
              includeDependenciesRecursively: false,
            },
            {
              // Game feedback is shared across game routes and modes. The PIN form
              // only needs the theme and transport from experience-core.
              name: "game-feedback",
              test(id) {
                return /\/features\/(?:experience-kit\/feedback\/experienceFeedbackService|theme\/preferences)\.ts$/u.test(id) ||
                  /\/features\/game\/(?:hooks\/useSceneAmbient|stores\/(?:haptics|sound)|utils\/(?:haptics|mediaPlayback|sfx|useSfx))\.ts$/u.test(id)
              },
              priority: 1,
              includeDependenciesRecursively: false,
            },
            {
              // React DOM is shared with the router. Keep it out of the
              // editor's DnD chunk so the router cannot pull that chunk in.
              name: "vendor-dnd",
              test: /\/@hello-pangea\/dnd\//u,
              priority: 1,
              includeDependenciesRecursively: false,
            },
            {
              name(id) {
                // Cross-mode scene infrastructure (pixi-host wiring, viewport/color/
                // random utils, the shared HUD components, the shared item registry)
                // is consumed BOTH by always-mounted/eager code (e.g. the player-side
                // item store) and by each mode's PixiJS renderer. Route it to its own
                // stable chunk BEFORE the mode-specific checks below — otherwise the
                // default chunker ties its fate to whichever mode chunk happens to
                // reference it, which drags that mode's whole (multi-hundred-KB)
                // lazy PixiJS bundle into the eager/modulepreload set (WP-899-B2).
                // The theme store stays shared with the eager UI.
                if (
                  id.includes("/experiences/_core/") ||
                  id.includes("/experiences/shared/") ||
                  id.endsWith("/flower-battle/growthStage.ts") ||
                  id.includes("/features/game/audience") ||
                  id.includes("/features/theme/store") ||
                  id.includes("/features/game/contexts/socket-context") ||
                  id.includes("/features/game/hooks/useRowsThatFit") ||
                  id.includes("/features/game/stores/lowLatency") ||
                  id.includes("/features/game/stores/manager") ||
                  id.includes("/features/game/utils/createStatus") ||
                  id.includes("/features/game/utils/monoNow") ||
                  id.includes("/features/game/utils/rank") ||
                  id.includes("/features/game/utils/teams") ||
                  id.includes(
                    "/features/game/components/player/flower-battle.types",
                  )
                ) {
                  return "experience-core"
                }
                // lucide-react icons are tree-shaken to one tiny module per icon.
                // A handful of icons (Trophy/MapPin/Star/Sparkles/…) are used BOTH
                // by eager app UI (trophy pages, PlayerFinalResults, …) AND by the
                // Presenter/PlayerStatus HUD components of the 3 experience modes.
                // Routing those specific, known-shared icon modules into a tiny
                // "vendor-icons" (or per-icon) chunk still lets the bundler
                // opportunistically home the module inside whichever mode chunk
                // references it (confirmed via build inspection — WP-899-B2),
                // dragging that mode's whole lazy PixiJS bundle into the eager set.
                // The existing "experience-core" chunk is already a stable, sizable
                // (500KB+) shared destination referenced by all 3 modes AND by
                // eager app code without that problem — route these specific icons
                // there instead of into a small, easily-reabsorbed icon chunk.
                const MODE_SHARED_ICON_FILES = new Set([
                  "trophy",
                  "map-pin",
                  "star",
                  "sparkles",
                  "snowflake",
                  "sprout",
                  "sun",
                  "sun-medium",
                  "umbrella",
                  "cloud-drizzle",
                  "cloud-lightning",
                  "cloud-rain",
                  "cloud-snow",
                  "flower-2",
                  "leaf",
                  "bug",
                ])
                const lucideIconMatch = /\/lucide-react\/dist\/esm\/icons\/([^/]+)\.mjs$/.exec(
                  id,
                )
                if (lucideIconMatch) {
                  if (MODE_SHARED_ICON_FILES.has(lucideIconMatch[1])) {
                    return "experience-core"
                  }
                  return `vendor-icon-${lucideIconMatch[1]}`
                }
                if (id.includes("lucide-react")) {
                  return "experience-core"
                }
                // Flower Battle's manager-config illustration and the item-vote
                // icons are needed eagerly (admin config screen resp. the
                // always-mounted FlowerPowerupVote UI) — unlike the rest of the
                // mode's (large) scene assets. Route just these out of the
                // "mode-flower-battle" group so they don't force the lazy PixiJS
                // scene bundle to preload (WP-899-B2).
                if (
                  id.includes("/experiences/flower-battle/assets/icons/") ||
                  id.includes(
                    "/assets/experiences/flower-battle/optimized/fixed/manager-illustration",
                  )
                ) {
                  return "experience-flower-battle-icons"
                }
                // Keep the phone HUDs and their helpers independent of the stage renderer.
                if (
                  id.endsWith("/pyramid/PyramidPlayerStatus.tsx") ||
                  id.endsWith("/flower-battle/FlowerBattlePlayerStatus.tsx") ||
                  id.endsWith("/flower-battle/useEffectAfterglow.ts")
                ) {
                  return undefined
                }
                // Mode modules (Pyramid, DeepSea, FlowerBattle) are dynamically imported
                // and should be routed to their own chunks — kept out of the eager bundle
                // and loaded on demand when the user enters that mode.
                if (id.includes("/experiences/pyramid/")) {
                  return "mode-pyramid"
                }
                if (id.includes("/experiences/deep-sea/")) {
                  return "mode-deep-sea"
                }
                if (id.includes("/experiences/flower-battle/")) {
                  return "mode-flower-battle"
                }
                if (!id.includes("node_modules")) {
                  return undefined
                }
                if (
                  id.includes("/react-dom/") ||
                  id.includes("/react/") ||
                  id.includes("/scheduler/")
                ) {
                  return "vendor-react"
                }
                if (
                  id.includes("framer-motion") ||
                  id.includes("motion-dom") ||
                  id.includes("motion-utils") ||
                  id.includes("/motion/") ||
                  id.includes("use-sound")
                ) {
                  // framer-motion/motion (+ their motion-dom/motion-utils deps) and
                  // use-sound are used both by eager app UI (page transitions,
                  // confetti, sound cues) and by the Flower Battle scene. Route
                  // them to the same stable "experience-core" chunk as the other
                  // cross-mode-shared vendor code above — a dedicated
                  // "vendor-motion" bucket still gets opportunistically absorbed
                  // into mode-flower-battle (confirmed via build inspection —
                  // WP-899-B2), dragging the whole lazy PixiJS bundle
                  // into the eager set.
                  return "experience-core"
                }
                if (id.includes("/@tanstack/")) {
                  return "vendor-router"
                }
                // Keep the ordered-map toSorted implementation identifiable for
                // the old-phone check. Let the other Radix packages follow usage.
                if (id.includes("/@radix-ui/react-collection/")) {
                  return "vendor-radix-collection"
                }
                if (id.includes("/i18next/") || id.includes("/react-i18next/")) {
                  return "vendor-i18n"
                }
                if (
                  id.includes("/react-markdown/") ||
                  id.includes("/remark-gfm/") ||
                  id.includes("/remark-") ||
                  id.includes("/micromark") ||
                  id.includes("/mdast-util-") ||
                  id.includes("/hast-util-") ||
                  id.includes("/unist-util-") ||
                  id.includes("/unified/") ||
                  id.includes("/vfile") ||
                  id.includes("/property-information/") ||
                  id.includes("/html-url-attributes/") ||
                  id.includes("/comma-separated-tokens/") ||
                  id.includes("/space-separated-tokens/") ||
                  id.includes("/decode-named-character-reference/") ||
                  id.includes("/character-entities") ||
                  id.includes("/markdown-table/") ||
                  id.includes("/longest-streak/") ||
                  id.includes("/zwitch/") ||
                  id.includes("/trough/") ||
                  id.includes("/bail/") ||
                  id.includes("/ccount/") ||
                  id.includes("/devlop/")
                ) {
                  return "vendor-markdown"
                }
                // canvas-confetti is only used during celebrations and is
                // dynamic-imported at its one call site (utils/confetti.ts, reached
                // via the shared celebration adapter from Podium/SharePage/etc.), so
                // route it to its OWN chunk — kept out of the eager bundle and
                // fetched on demand when a burst first fires.
                if (id.includes("/canvas-confetti/")) {
                  return "confetti"
                }
              },
            },
          ],
        },
      },
    },
  },
})
