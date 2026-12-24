import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { fileURLToPath } from "url"
import { defineConfig } from "vite"
import { VitePWA } from "vite-plugin-pwa"
import { version } from "../../package.json"

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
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
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: false, // manual register via virtual:pwa-register in main.tsx
      includeAssets: ["icon.svg"],
      manifest: {
        name: "Razzoozle Quiz",
        short_name: "Razzoozle",
        description: "Live quiz",
        theme_color: "#7c3aed",
        background_color: "#F4F1EA",
        display: "standalone",
        orientation: "portrait",
        start_url: "/",
        scope: "/",
        icons: [
          { src: "/pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "/pwa-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/pwa-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // Precache the hashed (immutable) assets, but NOT index.html: serve the
        // HTML shell NetworkFirst so a deploy is picked up on the next reload
        // (no double-reload). This app needs the websocket to function, so an
        // online-first shell is the right tradeoff (offline play is impossible
        // anyway); the runtime cache still covers a brief static-side blip.
        globPatterns: ["**/*.{js,css,woff2,woff,svg,png,webp}"],
        // The @dicebear avatar-gen chunk is large but loaded lazily on demand (only
        // when the avatar UI mounts), so it must NOT be precached — otherwise that
        // 3MB chunk blows the SW precache limit and fails the build. Exclude it; it
        // is fetched at runtime when first needed. Similarly, mode-* chunks
        // (Pyramid/DeepSea/FlowerBattle) are on-demand mode modules that must NOT be
        // precached — exclude them so they're fetched at runtime when the user
        // selects a game mode.
        globIgnores: ["**/dicebear-*.js", "**/mode-*.js"],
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
            options: {
              cacheName: "html-shell",
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 16 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/sounds\/.*\.mp3$/,
            handler: "CacheFirst",
            options: { cacheName: "sounds", expiration: { maxEntries: 20 } },
          },
        ],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 3000000,
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: {
      "@razzoozle/web": fileURLToPath(new URL("./src", import.meta.url)),
      "@razzoozle/common": fileURLToPath(
        new URL("../common/src", import.meta.url),
      ),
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
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        // Split heavy vendor libs into their own chunks for better caching
        // and parallel loading instead of one monolithic app bundle.
        manualChunks(id) {
          // Cross-mode scene infrastructure (pixi-host wiring, viewport/color/
          // random utils, the shared HUD components, the shared item registry)
          // is consumed BOTH by always-mounted/eager code (e.g. the player-side
          // item store) and by each mode's PixiJS renderer. Route it to its own
          // stable chunk BEFORE the mode-specific checks below — otherwise the
          // default chunker ties its fate to whichever mode chunk happens to
          // reference it, which drags that mode's whole (multi-hundred-KB)
          // lazy PixiJS bundle into the eager/modulepreload set (WP-899-B2).
          // The three Display components (each already lazy via React.lazy in
          // ExperienceDisplay.tsx) all pull the same ambient-sound hook, which
          // in turn touches the theme/sound/haptics stores and the feedback
          // service. Those stores are ALSO used by ordinary eager app UI, so
          // (same reasoning as above) they must get their own stable chunk
          // rather than being opportunistically homed inside whichever mode
          // chunk references them first (WP-899-B2).
          // Flower Battle's player-side files additionally pull the socket
          // context (and the small stores/utils it composes with) directly —
          // same reasoning as above: these are used pervasively by eager app
          // UI too, so give them the same stable home (WP-899-B2).
          if (
            id.includes("/experiences/_core/") ||
            id.includes("/experiences/shared/") ||
            id.includes("/features/theme/store") ||
            id.includes("/features/game/stores/sound") ||
            id.includes("/features/game/stores/haptics") ||
            id.includes("/features/game/utils/haptics") ||
            id.includes(
              "/features/experience-kit/feedback/experienceFeedbackService",
            ) ||
            id.includes("/features/game/hooks/useSceneAmbient") ||
            id.includes("/features/game/contexts/socket-context") ||
            id.includes("/features/game/stores/lowLatency") ||
            id.includes("/features/game/stores/manager") ||
            id.includes("/features/game/utils/createStatus") ||
            id.includes("/features/game/utils/monoNow") ||
            id.includes("/features/game/utils/sfx") ||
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
          if (id.includes("/@radix-ui/")) {
            return "vendor-radix"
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
          if (
            id.includes("/socket.io-client/") ||
            id.includes("/engine.io-client/") ||
            id.includes("/engine.io-parser/")
          ) {
            return "vendor-socket"
          }
          if (id.includes("/@tanstack/")) {
            return "vendor-router"
          }
          if (id.includes("/@hello-pangea/dnd/")) {
            return "vendor-dnd"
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
          // @dicebear/core + collection are heavy (~3MB) and dynamically imported
          // (see features/game/utils/dicebear.ts), so route them to their OWN chunk
          // — kept out of the eager "vendor" bundle and loaded lazily on demand.
          if (id.includes("/@dicebear/")) {
            return "dicebear"
          }
        },
      },
    },
  },
})
