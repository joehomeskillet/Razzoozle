// Imported into the service worker, see workbox.importScripts in vite.config.ts.
//
// Versions up to 8.x put off every reload under /quizz/. A phone that still has
// one cached would stay on its old assignment page, which can no longer hand in.
// So the first worker with this script reloads those windows, once. The empty
// cache remembers it: later updates never touch an open assignment.
const CHANGEOVER_DONE = "assignment-changeover-r9"
const ASSIGNMENT_PAGE = /^\/quizz\/[^/]+\/assignment\//

self.addEventListener("install", (event) => {
  // Without a previous version there is no old page, only a child typing a PIN.
  if (!self.registration.active) event.waitUntil(caches.open(CHANGEOVER_DONE))
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      if (await caches.has(CHANGEOVER_DONE)) return
      await caches.open(CHANGEOVER_DONE)
      for (const client of await self.clients.matchAll({ type: "window" })) {
        if (ASSIGNMENT_PAGE.test(new URL(client.url).pathname)) {
          // Not awaited: the page waits for this worker, which waits for this event.
          client.navigate(client.url).catch(() => {})
        }
      }
    })(),
  )
})
