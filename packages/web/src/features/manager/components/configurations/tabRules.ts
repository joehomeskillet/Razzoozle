export type TabRule = {
  key: string
  /**
   * Role visibility gate.
   *  - undefined → visible to both user and admin
   *  - "admin" → admin only
   *  - "user" → user only
   */
  roleGate?: "user" | "admin"
  /**
   * Feature gate.
   *  - "devMode" → only when RAZZOOLE_DEV is on
   *  - "klassenEnabled" → only when klassenEnabled is true
   */
  gated?: "devMode" | "klassenEnabled"
}

// Built-in tabs in navigation and fallback order.
export const BUILTIN_TAB_RULES = [
  { key: "play" },
  { key: "quiz" },
  { key: "catalog" },
  { key: "classes", gated: "klassenEnabled" },
  { key: "students", gated: "klassenEnabled" },
  { key: "media" },
  { key: "results" },
  { key: "submissions" },
  { key: "profile" },
  { key: "gamemode", roleGate: "admin" },
  { key: "ai", roleGate: "admin" },
  { key: "achievements", roleGate: "admin" },
  { key: "running", roleGate: "admin" },
  { key: "users", roleGate: "admin" },
  { key: "design", roleGate: "admin" },
  { key: "labels", roleGate: "admin", gated: "klassenEnabled" },
  { key: "dev", gated: "devMode", roleGate: "admin" },
] as const satisfies readonly TabRule[]

/**
 * Visibility gate for builtins based on role, dev mode, and klassenEnabled.
 */
export const isTabAllowed = (
  tab: TabRule,
  opts: { devMode: boolean; klassenEnabled: boolean; role: "admin" | "user" | null },
): boolean => {
  // Dev mode gate
  if (tab.gated === "devMode" && !opts.devMode) {
    return false
  }

  // Klassen enabled gate
  if (tab.gated === "klassenEnabled" && !opts.klassenEnabled) {
    return false
  }

  // Role gate
  if (tab.roleGate && tab.roleGate !== opts.role) {
    return false
  }

  return true
}

/** localStorage key for last-selected manager tab (reload continuity only). */
export const TAB_STORAGE_KEY = "rahoot_manager_tab"

// Map old German/alternate tab keys to new English keys for backwards compatibility.
export const oldToNewTabKeyMap: Record<string, string> = {
  klassen: "classes",
  schueler: "students",
  ki: "ai",
  quizz: "quiz",
}

/**
 * Default tab for `/manager/config` redirect: last valid stored tab, else first
 * allowed under current role/config gates. Unregistered/missing storage falls
 * through. Does not 404 — always returns a concrete key.
 */
export const resolveDefaultManagerTab = (opts?: {
  devMode?: boolean
  klassenEnabled?: boolean
  role?: "admin" | "user" | null
}): string => {
  const gateOpts = {
    devMode: Boolean(opts?.devMode),
    klassenEnabled: Boolean(opts?.klassenEnabled ?? false),
    role: opts?.role ?? "user",
  }
  const allowed = BUILTIN_TAB_RULES.filter((tab) => isTabAllowed(tab, gateOpts))
  const fallback = allowed[0]?.key ?? BUILTIN_TAB_RULES[0].key

  try {
    if (typeof window === "undefined") return fallback
    let stored = window.localStorage.getItem(TAB_STORAGE_KEY)
    if (!stored) return fallback
    // Backwards compatibility: map old German keys to new English keys
    if (stored in oldToNewTabKeyMap) {
      stored = oldToNewTabKeyMap[stored]
    }
    // Valid = known builtin key AND currently allowed
    if (allowed.some((tab) => tab.key === stored)) return stored
  } catch {
    // Ignore storage failures (private mode / quota).
  }

  return fallback
}
